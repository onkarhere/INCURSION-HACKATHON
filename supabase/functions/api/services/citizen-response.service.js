import { randomUUID } from 'node:crypto'
import { pool } from '../config/database.js'
import { ServiceError } from './grievance.service.js'
import { createNotification } from './notification.service.js'

async function respond(grievanceId,citizenId,expectedVersion,{outcome,note=null,rating=null,reasonCode=null,explanation=null},db=pool,requestId=null) {
  const client=await db.connect()
  try {
    await client.query('BEGIN')
    const locked=await client.query('SELECT id,tracking_id,status,version,current_officer_id FROM grievances WHERE id=$1 AND citizen_id=$2 FOR UPDATE',[grievanceId,citizenId])
    const grievance=locked.rows[0]
    if(!grievance) throw new ServiceError(404,'NOT_FOUND','The grievance was not found.')
    if(grievance.version!==expectedVersion) throw new ServiceError(409,'VERSION_CONFLICT','The grievance changed. Reload it and try again.')
    if(grievance.status!=='AWAITING_CITIZEN_VERIFICATION') throw new ServiceError(409,'NOT_AWAITING_RESPONSE','This grievance is not awaiting a citizen response.')
    const pending=await client.query(`SELECT id,attempt_number,submitted_at FROM resolution_attempts
      WHERE grievance_id=$1 AND status='SUBMITTED' ORDER BY attempt_number DESC LIMIT 1 FOR UPDATE`,[grievanceId])
    const attempt=pending.rows[0]
    if(!attempt) throw new ServiceError(409,'NO_PENDING_ATTEMPT','There is no submitted resolution attempt awaiting a response.')
    const verificationId=randomUUID()
    const verification=await client.query(`INSERT INTO citizen_verifications(id,resolution_attempt_id,grievance_id,citizen_id,outcome,note,rating)
      VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING responded_at`,[verificationId,attempt.id,grievanceId,citizenId,outcome,note,rating])
    const respondedAt=verification.rows[0].responded_at
    const attemptStatus=outcome==='ACCEPT'?'ACCEPTED':'DISPUTED'
    await client.query(`UPDATE resolution_attempts SET status=$2,
      responded_at=(SELECT responded_at FROM citizen_verifications WHERE id=$3) WHERE id=$1`,[attempt.id,attemptStatus,verificationId])
    let dispute=null
    if(outcome==='DISPUTE') {
      const disputeId=randomUUID()
      const inserted=await client.query(`INSERT INTO disputes(id,resolution_attempt_id,grievance_id,citizen_id,reason_code,explanation)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING created_at,followup_started_at,followup_deadline_at`,
        [disputeId,attempt.id,grievanceId,citizenId,reasonCode,explanation])
      dispute={id:disputeId,reasonCode,explanation,createdAt:inserted.rows[0].created_at,
        followupStartedAt:inserted.rows[0].followup_started_at,followupDeadlineAt:inserted.rows[0].followup_deadline_at}
    }
    const status=outcome==='ACCEPT'?'VERIFIED_RESOLVED':'DISPUTED'
    const updated=await client.query('UPDATE grievances SET status=$2,version=version+1 WHERE id=$1 RETURNING version',[grievanceId,status])
    await client.query(`INSERT INTO audit_events(grievance_id,actor_user_id,event_type,entity_type,entity_id,metadata,request_id)
      VALUES($1,$2,$3,'RESOLUTION_ATTEMPT',$4,$5::jsonb,$6)`,
      [grievanceId,citizenId,outcome==='ACCEPT'?'CITIZEN_ACCEPTED':'CITIZEN_DISPUTED',attempt.id,
        JSON.stringify(outcome==='ACCEPT'?{publicTitle:'Resolution accepted.',publicNote:'The grievance was verified resolved.'}:
          {reasonCode,publicTitle:'Resolution disputed.',publicNote:'The grievance was reopened for follow-up.'}),requestId])
    await createNotification(client, {
      recipientId: grievance.current_officer_id,
      grievanceId,
      type: outcome==='ACCEPT'?'CITIZEN_ACCEPTED':'CITIZEN_DISPUTED',
      payload: {
        trackingId: grievance.tracking_id,
        title: outcome==='ACCEPT'?'Resolution accepted by citizen':'Resolution disputed by citizen',
        body: outcome==='ACCEPT'?`${grievance.tracking_id} was verified resolved by the citizen.`:`${grievance.tracking_id} was disputed by the citizen and needs follow-up.`,
      },
    })
    await client.query('COMMIT')
    return {grievanceId,trackingId:grievance.tracking_id,status,version:updated.rows[0].version,
      resolutionAttempt:{id:attempt.id,attemptNumber:attempt.attempt_number,status:attemptStatus,submittedAt:attempt.submitted_at,respondedAt},
      verification:{id:verificationId,outcome,note,rating,respondedAt},...(dispute?{dispute}:{})}
  } catch(error) { await client.query('ROLLBACK'); throw error } finally {client.release()}
}

export function acceptResolution(grievanceId,citizenId,{expectedVersion,rating,comment},db=pool,requestId=null) {
  return respond(grievanceId,citizenId,expectedVersion,{outcome:'ACCEPT',note:comment??null,rating:rating??null},db,requestId)
}

export function disputeResolution(grievanceId,citizenId,{expectedVersion,reasonCode,explanation},db=pool,requestId=null) {
  return respond(grievanceId,citizenId,expectedVersion,{outcome:'DISPUTE',note:explanation??'No additional explanation provided.',reasonCode,explanation:explanation??null},db,requestId)
}
