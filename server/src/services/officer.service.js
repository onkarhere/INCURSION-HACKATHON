import { randomUUID } from 'node:crypto'
import { pool } from '../config/database.js'
import { ServiceError } from './grievance.service.js'
import { createNotification } from './notification.service.js'

const ALLOWED = new Set(['ASSIGNED','IN_PROGRESS','AWAITING_CITIZEN_VERIFICATION','DISPUTED','VERIFIED_RESOLVED'])

export async function officerQueue(officerId, { limit, offset, status }, db = pool) {
  const values = [officerId]
  const filter = status ? (values.push(status), ` AND g.status=$${values.length}`) : ''
  const count = await db.query(`SELECT count(*)::int AS total FROM grievances g WHERE g.current_officer_id=$1${filter}`, values)
  values.push(limit, offset)
  const result = await db.query(
    `SELECT g.id,g.tracking_id,g.title,g.category,g.status,g.created_at,g.updated_at,g.sla_deadline_at,
       (g.sla_stopped_at IS NULL AND g.sla_deadline_at < now()) AS overdue,
       g.version,a.id AS assignment_id,a.assigned_at,a.department_id,d.name AS department
     FROM grievances g JOIN assignments a ON a.id=g.current_assignment_id AND a.ended_at IS NULL
     JOIN departments d ON d.id=a.department_id WHERE g.current_officer_id=$1${filter}
     ORDER BY g.created_at DESC,g.id LIMIT $${values.length-1} OFFSET $${values.length}`,
    values,
  )
  return { items: result.rows.map((r)=>({ id:r.id,trackingId:r.tracking_id,title:r.title,category:r.category,status:r.status,
    department:r.department,assignment:{id:r.assignment_id,assignedAt:r.assigned_at},slaDeadlineAt:r.sla_deadline_at,
    overdue:r.overdue,createdAt:r.created_at,updatedAt:r.updated_at,version:r.version })),total:count.rows[0].total,limit,offset }
}

export async function officerDetails(grievanceId, officerId, db = pool) {
  const result = await db.query(
    `SELECT g.id,g.tracking_id,g.citizen_id,g.category,g.title,g.description,g.address,g.landmark,g.city,g.latitude,g.longitude,
       g.priority,g.status,g.version,g.created_at,g.updated_at,g.sla_started_at,g.sla_deadline_at,g.sla_stopped_at,
       d.name AS department,a.id AS current_assignment_id,a.assigned_at AS current_assigned_at
     FROM grievances g JOIN assignments a ON a.id=g.current_assignment_id AND a.ended_at IS NULL
     JOIN departments d ON d.id=a.department_id WHERE g.id=$1 AND g.current_officer_id=$2`,[grievanceId,officerId])
  if (!result.rowCount) return null
  const g=result.rows[0]
  const [assignments,actions,attempts,verifications,disputes,evidence]=await Promise.all([
    db.query(`SELECT a.id,d.name AS department,o.display_name AS officer,a.assigned_at,a.ended_at,a.handoff_reason
      FROM assignments a JOIN departments d ON d.id=a.department_id JOIN officers o ON o.user_id=a.officer_id
      WHERE a.grievance_id=$1 ORDER BY a.assigned_at,a.id`,[grievanceId]),
    db.query(`SELECT id,assignment_id,action_type,note,created_at FROM officer_actions WHERE grievance_id=$1 ORDER BY created_at,id`,[grievanceId]),
    db.query(`SELECT id,assignment_id,attempt_number,claim_text,status,submitted_at,responded_at FROM resolution_attempts
      WHERE grievance_id=$1 ORDER BY attempt_number`,[grievanceId]),
    db.query(`SELECT cv.id,cv.resolution_attempt_id,cv.outcome,cv.note,cv.rating,cv.responded_at FROM citizen_verifications cv
      WHERE cv.grievance_id=$1 ORDER BY cv.responded_at,cv.id`,[grievanceId]),
    db.query(`SELECT id,resolution_attempt_id,reason_code,explanation,created_at,followup_started_at,followup_deadline_at,followup_completed_at
      FROM disputes WHERE grievance_id=$1 ORDER BY created_at,id`,[grievanceId]),
    db.query(`SELECT id,uploaded_by,officer_action_id,resolution_attempt_id,original_filename,media_type,size_bytes,created_at
      FROM evidence WHERE grievance_id=$1 ORDER BY created_at,id`,[grievanceId]),
  ])
  return { id:g.id,trackingId:g.tracking_id,category:g.category,title:g.title,description:g.description,
    location:{address:g.address,landmark:g.landmark,city:g.city,latitude:g.latitude,longitude:g.longitude},priority:g.priority,
    status:g.status,version:g.version,department:g.department,filedAt:g.created_at,updatedAt:g.updated_at,
    sla:{startedAt:g.sla_started_at,deadlineAt:g.sla_deadline_at,stoppedAt:g.sla_stopped_at},
    currentAssignment:{id:g.current_assignment_id,assignedAt:g.current_assigned_at},
    assignments:assignments.rows,actions:actions.rows, resolutionAttempts:attempts.rows, citizenVerifications:verifications.rows,
    disputes:disputes.rows,evidence:evidence.rows }
}

async function lockCurrent(grievanceId, officerId, expectedVersion, client) {
  const result=await client.query(`SELECT g.*,a.id AS active_assignment_id FROM grievances g
    JOIN assignments a ON a.id=g.current_assignment_id AND a.ended_at IS NULL
    WHERE g.id=$1 AND g.current_officer_id=$2 FOR UPDATE OF g`,[grievanceId,officerId])
  const g=result.rows[0]
  if(!g) throw new ServiceError(404,'NOT_FOUND','The grievance is not currently assigned to you.')
  if(g.version!==expectedVersion) throw new ServiceError(409,'VERSION_CONFLICT','The grievance changed. Reload it and try again.')
  if(!ALLOWED.has(g.status)) throw new ServiceError(409,'INVALID_LIFECYCLE_STATE','This grievance cannot be changed in its current status.')
  return g
}

async function attachEvidence(client, ids, grievanceId, parentColumn, parentId) {
  if(!ids?.length) return
  const otherParent=parentColumn==='officer_action_id'?'resolution_attempt_id':'officer_action_id'
  const update=await client.query(`UPDATE evidence SET ${parentColumn}=$3 WHERE id=ANY($1::uuid[]) AND grievance_id=$2
    AND ${parentColumn} IS NULL AND ${otherParent} IS NULL`,[ids,grievanceId,parentId])
  if(update.rowCount!==ids.length) throw new ServiceError(400,'INVALID_EVIDENCE_REFERENCE','One or more evidence references are unavailable for this grievance.')
}

export async function recordOfficerAction(grievanceId, officerId, { actionType,note,evidenceIds,expectedVersion }, db=pool, requestId=null) {
  const client=await db.connect()
  try {
    await client.query('BEGIN')
    const g=await lockCurrent(grievanceId,officerId,expectedVersion,client)
    if(!['ASSIGNED','IN_PROGRESS','DISPUTED'].includes(g.status)) throw new ServiceError(409,'INVALID_LIFECYCLE_STATE','Actions are not allowed while citizen verification is pending or the grievance is closed.')
    const id=randomUUID()
    const inserted=await client.query('INSERT INTO officer_actions(id,grievance_id,officer_id,assignment_id,action_type,note) VALUES($1,$2,$3,$4,$5,$6) RETURNING created_at',
      [id,grievanceId,officerId,g.active_assignment_id,actionType,note])
    await attachEvidence(client,evidenceIds,grievanceId,'officer_action_id',id)
    const changed=await client.query(`UPDATE grievances SET status=CASE WHEN status IN ('ASSIGNED','DISPUTED') THEN 'IN_PROGRESS' ELSE status END,
      version=version+1 WHERE id=$1 RETURNING version,status`,[grievanceId])
    await client.query(`INSERT INTO audit_events(grievance_id,actor_user_id,event_type,entity_type,entity_id,metadata,request_id)
      VALUES($1,$2,'OFFICER_ACTION_RECORDED','OFFICER_ACTION',$3,$4::jsonb,$5)`,
      [grievanceId,officerId,id,JSON.stringify({actionType,publicTitle:'Officer work recorded.',publicNote:'Work is underway.'}),requestId])
    await createNotification(client, {
      recipientId: g.citizen_id,
      grievanceId,
      type: 'OFFICER_ACTION',
      payload: { trackingId: g.tracking_id, title: 'Officer work recorded', body: `${g.tracking_id}: ${actionType} was recorded.` },
    })
    await client.query('COMMIT')
    return {id,grievanceId,assignmentId:g.active_assignment_id,actionType,note,createdAt:inserted.rows[0].created_at,status:changed.rows[0].status,version:changed.rows[0].version}
  } catch(error) { await client.query('ROLLBACK'); throw error } finally {client.release()}
}

export async function submitResolutionAttempt(grievanceId, officerId, { claimText,evidenceIds,expectedVersion }, db=pool, requestId=null) {
  const client=await db.connect()
  try {
    await client.query('BEGIN')
    const g=await lockCurrent(grievanceId,officerId,expectedVersion,client)
    if(!['ASSIGNED','IN_PROGRESS'].includes(g.status)) throw new ServiceError(409,'INVALID_LIFECYCLE_STATE','A resolution attempt cannot be submitted in this status.')
    const numberResult=await client.query('SELECT COALESCE(max(attempt_number),0)::int+1 AS next FROM resolution_attempts WHERE grievance_id=$1',[grievanceId])
    const attemptNumber=numberResult.rows[0].next
    const attemptId=randomUUID()
    const inserted=await client.query(`INSERT INTO resolution_attempts(id,grievance_id,officer_id,assignment_id,attempt_number,claim_text)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING submitted_at`,[attemptId,grievanceId,officerId,g.active_assignment_id,attemptNumber,claimText])
    await attachEvidence(client,evidenceIds,grievanceId,'resolution_attempt_id',attemptId)
    const updated=await client.query(`UPDATE grievances SET status='AWAITING_CITIZEN_VERIFICATION',
      sla_stopped_at=CASE WHEN $2=1 THEN (SELECT submitted_at FROM resolution_attempts WHERE id=$3) ELSE sla_stopped_at END,
      version=version+1 WHERE id=$1 RETURNING version`,[grievanceId,attemptNumber,attemptId])
    await client.query(`INSERT INTO audit_events(grievance_id,actor_user_id,event_type,entity_type,entity_id,metadata,request_id)
      VALUES($1,$2,'RESOLUTION_SUBMITTED','RESOLUTION_ATTEMPT',$3,$4::jsonb,$5)`,
      [grievanceId,officerId,attemptId,JSON.stringify({attemptNumber,publicTitle:'Resolution submitted.',publicNote:'The resolution is awaiting citizen verification.'}),requestId])
    await createNotification(client, {
      recipientId: g.citizen_id,
      grievanceId,
      type: 'RESOLUTION_SUBMITTED',
      payload: { trackingId: g.tracking_id, title: 'Resolution submitted', body: `${g.tracking_id} is awaiting your verification.` },
    })
    await client.query('COMMIT')
    return {id:attemptId,grievanceId,assignmentId:g.active_assignment_id,attemptNumber,claimText,status:'SUBMITTED',
      submittedAt:inserted.rows[0].submitted_at,grievanceStatus:'AWAITING_CITIZEN_VERIFICATION',version:updated.rows[0].version}
  } catch(error) { await client.query('ROLLBACK'); throw error } finally {client.release()}
}
