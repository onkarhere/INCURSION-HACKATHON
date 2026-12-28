import { createHash,randomUUID } from 'node:crypto'
import { pool } from '../config/database.js'
import { ServiceError } from './grievance.service.js'
import { readEvidenceFile,removeEvidenceFiles,validateEvidenceFiles,writeEvidenceFile } from './evidence.storage.js'

const CITIZEN_STATES=new Set(['FILED','ASSIGNED','IN_PROGRESS','AWAITING_CITIZEN_VERIFICATION','DISPUTED'])
const OFFICER_STATES=new Set(['ASSIGNED','IN_PROGRESS','DISPUTED'])

export async function uploadEvidence({grievanceId,actorId,role,files,officerActionId=null,resolutionAttemptId=null},db=pool,storageDirectory,requestId=null) {
  const validated=validateEvidenceFiles(files)
  if(role==='OFFICER'&&officerActionId&&resolutionAttemptId) throw new ServiceError(400,'INVALID_ASSOCIATION','Evidence can be linked to an action or resolution attempt, not both.')
  const written=[]
  const client=await db.connect()
  let committed=false
  try {
    await client.query('BEGIN')
    const locked=await client.query('SELECT id,citizen_id,current_officer_id,current_assignment_id,status FROM grievances WHERE id=$1 FOR UPDATE',[grievanceId])
    const grievance=locked.rows[0]
    if(!grievance) throw new ServiceError(404,'NOT_FOUND','The grievance was not found.')
    if(role==='CITIZEN') {
      if(grievance.citizen_id!==actorId) throw new ServiceError(404,'NOT_FOUND','The grievance was not found.')
      if(!CITIZEN_STATES.has(grievance.status)) throw new ServiceError(409,'EVIDENCE_CLOSED','Evidence cannot be added in the current grievance status.')
    } else if(role==='OFFICER') {
      if(grievance.current_officer_id!==actorId||!grievance.current_assignment_id) throw new ServiceError(404,'NOT_FOUND','The grievance was not found.')
      if(!OFFICER_STATES.has(grievance.status)) throw new ServiceError(409,'EVIDENCE_CLOSED','Evidence cannot be added in the current grievance status.')
      const active=await client.query('SELECT 1 FROM assignments WHERE id=$1 AND grievance_id=$2 AND officer_id=$3 AND ended_at IS NULL',
        [grievance.current_assignment_id,grievanceId,actorId])
      if(!active.rowCount) throw new ServiceError(404,'NOT_FOUND','The grievance was not found.')
      if(officerActionId) {
        const match=await client.query('SELECT 1 FROM officer_actions WHERE id=$1 AND grievance_id=$2 AND officer_id=$3 AND assignment_id=$4',
          [officerActionId,grievanceId,actorId,grievance.current_assignment_id])
        if(!match.rowCount) throw new ServiceError(400,'INVALID_ASSOCIATION','The officer action does not belong to this current assignment.')
      }
      if(resolutionAttemptId) {
        const match=await client.query('SELECT 1 FROM resolution_attempts WHERE id=$1 AND grievance_id=$2 AND officer_id=$3 AND assignment_id=$4',
          [resolutionAttemptId,grievanceId,actorId,grievance.current_assignment_id])
        if(!match.rowCount) throw new ServiceError(400,'INVALID_ASSOCIATION','The resolution attempt does not belong to this current assignment.')
      }
    } else throw new ServiceError(403,'FORBIDDEN','You are not allowed to upload evidence.')

    const existing=await client.query('SELECT count(*)::int AS count FROM evidence WHERE grievance_id=$1',[grievanceId])
    if(existing.rows[0].count+validated.length>10) throw new ServiceError(409,'EVIDENCE_LIMIT_REACHED','A grievance may have at most ten evidence files.')
    for(const file of validated) written.push(await writeEvidenceFile(storageDirectory,file))

    const evidence=[]
    for(let i=0;i<validated.length;i++) {
      const file=validated[i]
      const id=randomUUID()
      const result=await client.query(`INSERT INTO evidence(id,grievance_id,uploaded_by,officer_action_id,resolution_attempt_id,
        storage_key,original_filename,media_type,size_bytes,sha256)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,original_filename,media_type,size_bytes,created_at,officer_action_id,resolution_attempt_id`,
        [id,grievanceId,actorId,role==='OFFICER'?officerActionId:null,role==='OFFICER'?resolutionAttemptId:null,
          written[i].storageKey,file.originalFilename,file.mediaType,file.sizeBytes,createHash('sha256').update(file.buffer).digest('hex')])
      evidence.push(result.rows[0])
      await client.query(`INSERT INTO audit_events(grievance_id,actor_user_id,event_type,entity_type,entity_id,metadata,request_id)
        VALUES($1,$2,'EVIDENCE_UPLOADED','EVIDENCE',$3,$4::jsonb,$5)`,
        [grievanceId,actorId,id,JSON.stringify({originalFilename:file.originalFilename,mediaType:file.mediaType,sizeBytes:file.sizeBytes}),requestId])
    }
    await client.query('COMMIT')
    committed=true
    return evidence.map((row)=>({id:row.id,filename:row.original_filename,mediaType:row.media_type,sizeBytes:Number(row.size_bytes),
      createdAt:row.created_at,officerActionId:row.officer_action_id,resolutionAttemptId:row.resolution_attempt_id}))
  } catch(error) {
    try { await client.query('ROLLBACK') } catch {}
    throw error
  } finally {
    client.release()
    if(!committed) await removeEvidenceFiles(written.map((file)=>file.filePath))
  }
}

export async function getEvidence(evidenceId,user,db=pool,storageDirectory) {
  const result=await db.query(`SELECT e.id,e.grievance_id,e.storage_key,e.original_filename,e.media_type,e.size_bytes,
    g.citizen_id,g.current_officer_id,g.status FROM evidence e JOIN grievances g ON g.id=e.grievance_id WHERE e.id=$1`,[evidenceId])
  const row=result.rows[0]
  if(!row) return null
  const role=user.role
  const allowed=(role==='CITIZEN'&&row.citizen_id===user.id)
    ||(role==='OFFICER'&&row.current_officer_id===user.id)
    ||(role==='ASSIGNER'&&row.status!=='VERIFIED_RESOLVED')
    ||role==='OVERSIGHT'
  if(!allowed) return null
  return {metadata:{id:row.id,grievanceId:row.grievance_id,filename:row.original_filename,mediaType:row.media_type,sizeBytes:Number(row.size_bytes)},
    buffer:await readEvidenceFile(storageDirectory,row.storage_key)}
}
