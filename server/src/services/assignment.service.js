import { randomUUID } from 'node:crypto'
import { pool } from '../config/database.js'
import { ServiceError } from './grievance.service.js'
import { createNotification } from './notification.service.js'

export async function assignGrievance(grievanceId, actorId, input, db = pool, requestId = null) {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const locked = await client.query('SELECT * FROM grievances WHERE id = $1 FOR UPDATE', [grievanceId])
    const grievance = locked.rows[0]
    if (!grievance) throw new ServiceError(404, 'NOT_FOUND', 'The requested grievance was not found.')
    if (grievance.version !== input.expectedVersion) throw new ServiceError(409, 'VERSION_CONFLICT', 'The grievance changed. Reload it and try again.')
    if (!['FILED', 'ASSIGNED', 'IN_PROGRESS', 'AWAITING_CITIZEN_VERIFICATION', 'DISPUTED'].includes(grievance.status)) {
      throw new ServiceError(409, 'INVALID_LIFECYCLE_STATE', 'This grievance cannot be assigned in its current status.')
    }
    if (grievance.status === 'FILED' && input.departmentId !== grievance.target_department_id) {
      throw new ServiceError(400, 'DEPARTMENT_MISMATCH', 'Initial assignment must use the grievance routing department.')
    }
    const officer = await client.query(
      `SELECT o.user_id, o.department_id, o.display_name FROM officers o JOIN users u ON u.id=o.user_id
       WHERE o.user_id=$1 AND o.department_id=$2 AND o.is_active AND u.is_active AND u.role='OFFICER' FOR SHARE OF o,u`,
      [input.officerId, input.departmentId],
    )
    if (!officer.rowCount) throw new ServiceError(400, 'INVALID_OFFICER', 'The selected officer is not active in that department.')
    const isInitial = grievance.status === 'FILED'
    if (!isInitial && !input.handoffReason?.trim()) throw new ServiceError(400, 'HANDOFF_REASON_REQUIRED', 'A hand-off reason is required for reassignment.')
    const assignmentId = randomUUID()
    if (!isInitial) {
      await client.query('UPDATE assignments SET ended_at=now(), handoff_reason=$2 WHERE id=$1 AND ended_at IS NULL',
        [grievance.current_assignment_id, input.handoffReason.trim()])
    }
    await client.query(
      'INSERT INTO assignments (id, grievance_id, department_id, officer_id, assigned_by) VALUES ($1,$2,$3,$4,$5)',
      [assignmentId, grievanceId, input.departmentId, input.officerId, actorId],
    )
    const update = isInitial
      ? `UPDATE grievances SET status='ASSIGNED', department_id=$2, current_officer_id=$3, current_assignment_id=$4,
           sla_started_at=now(), sla_deadline_at=now() + make_interval(hours => sr.resolution_hours),
           sla_duration_hours=sr.resolution_hours, version=version+1
         FROM sla_rules sr WHERE grievances.id=$1 AND sr.id=grievances.sla_rule_id RETURNING grievances.version, grievances.sla_started_at, grievances.sla_deadline_at`
      : `UPDATE grievances SET department_id=$2, current_officer_id=$3, current_assignment_id=$4,
           version=version+1 WHERE id=$1 RETURNING version, sla_started_at, sla_deadline_at`
    const updated = await client.query(update, [grievanceId, input.departmentId, input.officerId, assignmentId])
    const type = isInitial ? 'ASSIGNED' : 'TRANSFERRED'
    await client.query(
      `INSERT INTO audit_events (grievance_id, actor_user_id, event_type, entity_type, entity_id, metadata, request_id)
       VALUES ($1,$2,$3,'ASSIGNMENT',$4,$5::jsonb,$6)`,
      [grievanceId, actorId, type, assignmentId, JSON.stringify({ department: null,
        publicTitle: isInitial ? 'Assigned to department' : 'Case reassigned', publicNote: isInitial ? 'The case was assigned for review.' : 'The case was transferred for continued handling.' }), requestId],
    )
    await createNotification(client, {
      recipientId: input.officerId,
      grievanceId,
      type: isInitial ? 'GRIEVANCE_ASSIGNED' : 'GRIEVANCE_TRANSFERRED',
      payload: {
        trackingId: grievance.tracking_id,
        title: isInitial ? 'New grievance assigned' : 'Grievance transferred to you',
        body: `${grievance.tracking_id} is now assigned to you.`,
      },
    })
    await client.query('COMMIT')
    return { grievanceId, status: isInitial ? 'ASSIGNED' : grievance.status, version: updated.rows[0].version,
      assignmentId, officerId: input.officerId, departmentId: input.departmentId,
      slaStartedAt: updated.rows[0].sla_started_at, slaDeadlineAt: updated.rows[0].sla_deadline_at }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally { client.release() }
}
