import { randomInt, randomUUID } from 'node:crypto'
import { pool } from '../config/database.js'
import { createNotification } from './notification.service.js'

export class ServiceError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code }
}

function publicRow(row) {
  return {
    trackingId: row.tracking_id,
    status: row.status,
    department: row.public_department,
    filedAt: row.created_at,
    updatedAt: row.updated_at,
    awaitingCitizenVerification: row.status === 'AWAITING_CITIZEN_VERIFICATION',
    hasDisputedResolution: row.has_dispute,
    events: row.events,
  }
}

export async function fileGrievance(userId, input, db = pool, requestId = null) {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const route = await client.query(
      `SELECT sr.id AS sla_rule_id, sr.department_id, d.name AS department
       FROM sla_rules sr JOIN departments d ON d.id = sr.department_id
       WHERE sr.category = $1 AND sr.is_active AND d.is_active
         AND sr.effective_from <= now() AND (sr.effective_to IS NULL OR sr.effective_to > now())`,
      [input.category],
    )
    if (!route.rowCount) throw new ServiceError(400, 'INVALID_CATEGORY', 'The selected category is not available.')
    let inserted
    for (let attempt = 0; attempt < 3 && !inserted; attempt += 1) {
      const trackingId = `GR-${new Date().getUTCFullYear()}-${randomInt(10000, 100000000)}`
      const result = await client.query(
        `INSERT INTO grievances (id, tracking_id, citizen_id, category, title, description, address, landmark, city, latitude, longitude, sla_rule_id, target_department_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (tracking_id) DO NOTHING RETURNING id, tracking_id, status, category, title, description, created_at, target_department_id`,
        [randomUUID(), trackingId, userId, input.category, input.title, input.description, input.location.address ?? null,
          input.location.landmark ?? null, input.location.city ?? null, input.location.latitude ?? null,
          input.location.longitude ?? null, route.rows[0].sla_rule_id, route.rows[0].department_id],
      )
      inserted = result.rows[0]
    }
    if (!inserted) throw new ServiceError(503, 'TRACKING_ID_UNAVAILABLE', 'A tracking ID could not be generated. Please try again.')
    await client.query(
      `INSERT INTO audit_events (grievance_id, actor_user_id, event_type, entity_type, metadata, request_id)
       VALUES ($1,$2,'GRIEVANCE_FILED','GRIEVANCE',$3::jsonb,$4)`,
      [inserted.id, userId, JSON.stringify({ publicTitle: 'Grievance filed.', publicNote: 'Your grievance was filed.' }), requestId],
    )
    let status = inserted.status
    let version = 1
    let officer = null
    if (input.autoAssign) {
      const officerRow = await client.query(
        `SELECT o.user_id, o.display_name FROM officers o JOIN users u ON u.id = o.user_id
         WHERE o.department_id = $1 AND o.is_active AND u.is_active AND u.role = 'OFFICER'
         ORDER BY o.created_at, o.user_id LIMIT 1`,
        [route.rows[0].department_id],
      )
      const actorRow = await client.query(
        `SELECT id FROM users WHERE role IN ('ASSIGNER','ADMIN') AND is_active ORDER BY created_at, id LIMIT 1`,
      )
      if (officerRow.rowCount && actorRow.rowCount) {
        const assignmentId = randomUUID()
        await client.query(
          'INSERT INTO assignments (id, grievance_id, department_id, officer_id, assigned_by) VALUES ($1,$2,$3,$4,$5)',
          [assignmentId, inserted.id, route.rows[0].department_id, officerRow.rows[0].user_id, actorRow.rows[0].id],
        )
        const updated = await client.query(
          `UPDATE grievances SET status = 'ASSIGNED', department_id = $2, current_officer_id = $3, current_assignment_id = $4,
             sla_started_at = now(), sla_deadline_at = now() + make_interval(hours => sr.resolution_hours),
             sla_duration_hours = sr.resolution_hours, version = version + 1
           FROM sla_rules sr WHERE grievances.id = $1 AND sr.id = grievances.sla_rule_id
           RETURNING version`,
          [inserted.id, route.rows[0].department_id, officerRow.rows[0].user_id, assignmentId],
        )
        await client.query(
          `INSERT INTO audit_events (grievance_id, actor_user_id, event_type, entity_type, entity_id, metadata, request_id)
           VALUES ($1,$2,'ASSIGNED','ASSIGNMENT',$3,$4::jsonb,$5)`,
          [inserted.id, actorRow.rows[0].id, assignmentId,
            JSON.stringify({ department: null, publicTitle: 'Assigned to department', publicNote: 'The case was assigned for review.' }), requestId],
        )
        await createNotification(client, {
          recipientId: officerRow.rows[0].user_id,
          grievanceId: inserted.id,
          type: 'GRIEVANCE_ASSIGNED',
          payload: { trackingId: inserted.tracking_id, title: 'New grievance assigned', body: `${inserted.tracking_id} is now assigned to you.` },
        })
        status = 'ASSIGNED'
        version = updated.rows[0].version
        officer = { id: officerRow.rows[0].user_id, name: officerRow.rows[0].display_name }
      }
    }
    await client.query('COMMIT')
    return { id: inserted.id, trackingId: inserted.tracking_id, status, category: inserted.category,
      title: inserted.title, description: inserted.description, department: route.rows[0].department,
      officer, createdAt: inserted.created_at, version }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally { client.release() }
}

export async function listMine(userId, { limit, offset, status }, db = pool) {
  const values = [userId]
  let statusClause = ''
  if (status) { values.push(status); statusClause = ` AND g.status = $${values.length}` }
  const count = await db.query(`SELECT count(*)::int AS total FROM grievances g WHERE g.citizen_id = $1${statusClause}`, values)
  values.push(limit, offset)
  const rows = await db.query(
    `SELECT g.id, g.tracking_id, g.status, g.category, g.title, g.created_at, g.updated_at,
       COALESCE(cd.name, td.name) AS department, g.version
     FROM grievances g LEFT JOIN departments cd ON cd.id = g.department_id
     JOIN departments td ON td.id = g.target_department_id
     WHERE g.citizen_id = $1${statusClause} ORDER BY g.created_at DESC, g.id
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  )
  return { items: rows.rows.map((r) => ({ id: r.id, trackingId: r.tracking_id, status: r.status, category: r.category,
    title: r.title, department: r.department, createdAt: r.created_at, updatedAt: r.updated_at, version: r.version })),
    total: count.rows[0].total, limit, offset }
}

export async function grievanceDetails(id, db = pool) {
  const result = await db.query(
    `SELECT g.id, g.tracking_id, g.citizen_id, g.category, g.title, g.description, g.address, g.landmark, g.city,
       g.latitude, g.longitude, g.priority, g.status, g.department_id, g.current_officer_id, g.sla_started_at,
       g.sla_deadline_at, g.sla_stopped_at, g.version, g.created_at, g.updated_at, COALESCE(cd.name, td.name) AS department
     FROM grievances g LEFT JOIN departments cd ON cd.id = g.department_id
     JOIN departments td ON td.id = g.target_department_id WHERE g.id = $1`, [id],
  )
  if (!result.rowCount) return null
  const row = result.rows[0]
  const [assignments, events, attempts, actions, evidence] = await Promise.all([
    db.query(`SELECT a.id, a.department_id, d.name AS department, a.officer_id, o.display_name AS officer,
       a.assigned_by, a.assigned_at, a.ended_at, a.handoff_reason
       FROM assignments a JOIN departments d ON d.id = a.department_id JOIN officers o ON o.user_id = a.officer_id
       WHERE a.grievance_id = $1 ORDER BY a.assigned_at`, [id]),
    db.query(`SELECT event_type, metadata, created_at FROM audit_events WHERE grievance_id = $1 ORDER BY created_at, id`, [id]),
    db.query(`SELECT ra.id,ra.attempt_number,ra.claim_text,ra.status,ra.submitted_at,ra.responded_at,
       o.display_name AS officer,cv.outcome AS verification_outcome,cv.note AS verification_note,cv.rating AS verification_rating,
       cv.responded_at AS verification_responded_at,d.reason_code AS dispute_reason_code,d.explanation AS dispute_explanation,
       d.created_at AS dispute_created_at,d.followup_started_at,d.followup_deadline_at,d.followup_completed_at
       FROM resolution_attempts ra JOIN officers o ON o.user_id=ra.officer_id
       LEFT JOIN citizen_verifications cv ON cv.resolution_attempt_id=ra.id
       LEFT JOIN disputes d ON d.resolution_attempt_id=ra.id
       WHERE ra.grievance_id=$1 ORDER BY ra.attempt_number`, [id]),
    db.query(`SELECT id,action_type,note,created_at FROM officer_actions WHERE grievance_id=$1 ORDER BY created_at,id`, [id]),
    db.query(`SELECT id,original_filename,media_type,size_bytes,created_at,officer_action_id,resolution_attempt_id
       FROM evidence WHERE grievance_id=$1 ORDER BY created_at,id`, [id]),
  ])
  return { id: row.id, trackingId: row.tracking_id, category: row.category, title: row.title, description: row.description,
    location: { address: row.address, landmark: row.landmark, city: row.city, latitude: row.latitude, longitude: row.longitude },
    priority: row.priority, status: row.status, department: row.department, version: row.version, filedAt: row.created_at,
    updatedAt: row.updated_at, sla: { startedAt: row.sla_started_at, deadlineAt: row.sla_deadline_at, stoppedAt: row.sla_stopped_at },
    assignments: assignments.rows, resolutionAttempts: attempts.rows.map((attempt) => ({ id:attempt.id,attemptNumber:attempt.attempt_number,
      officer:attempt.officer,claimText:attempt.claim_text,status:attempt.status,submittedAt:attempt.submitted_at,respondedAt:attempt.responded_at,
      verification:attempt.verification_outcome?{outcome:attempt.verification_outcome,note:attempt.verification_note,rating:attempt.verification_rating,
        respondedAt:attempt.verification_responded_at}:null,
      dispute:attempt.dispute_reason_code?{reasonCode:attempt.dispute_reason_code,explanation:attempt.dispute_explanation,createdAt:attempt.dispute_created_at,
        followupStartedAt:attempt.followup_started_at,followupDeadlineAt:attempt.followup_deadline_at,followupCompletedAt:attempt.followup_completed_at}:null })),
    actions: actions.rows.map((action) => ({ id:action.id,actionType:action.action_type,note:action.note,createdAt:action.created_at })),
    evidence: evidence.rows.map((item) => ({ id:item.id,filename:item.original_filename,mediaType:item.media_type,sizeBytes:Number(item.size_bytes),
      createdAt:item.created_at,officerActionId:item.officer_action_id,resolutionAttemptId:item.resolution_attempt_id })),
    timeline: events.rows.map((event) => ({ type: event.event_type, createdAt: event.created_at,
      publicTitle: event.metadata.publicTitle ?? null, publicNote: event.metadata.publicNote ?? null })) }
}

export async function publicTracking(trackingId, db = pool) {
  const result = await db.query(
    `SELECT g.tracking_id, g.status, g.created_at, g.updated_at, COALESCE(cd.name, td.name) AS public_department,
       EXISTS (SELECT 1 FROM disputes d WHERE d.grievance_id = g.id) AS has_dispute,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('type', e.event_type, 'createdAt', e.created_at,
         'title', CASE e.event_type WHEN 'GRIEVANCE_FILED' THEN 'Grievance filed.' WHEN 'ASSIGNED' THEN 'Assigned to department.'
           WHEN 'TRANSFERRED' THEN 'Case transferred.' WHEN 'RESOLUTION_SUBMITTED' THEN 'Resolution submitted.'
           WHEN 'CITIZEN_ACCEPTED' THEN 'Resolution accepted.' WHEN 'CITIZEN_DISPUTED' THEN 'Resolution disputed.' END)
         ORDER BY e.created_at, e.id)
         FROM audit_events e WHERE e.grievance_id = g.id AND e.event_type IN
           ('GRIEVANCE_FILED','ASSIGNED','TRANSFERRED','RESOLUTION_SUBMITTED','CITIZEN_ACCEPTED','CITIZEN_DISPUTED')), '[]'::jsonb) AS events
     FROM grievances g LEFT JOIN departments cd ON cd.id = g.department_id
     JOIN departments td ON td.id = g.target_department_id WHERE g.tracking_id = $1`, [trackingId],
  )
  return result.rowCount ? publicRow(result.rows[0]) : null
}
