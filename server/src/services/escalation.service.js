import { pool } from '../config/database.js'

export const ESCALATION_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'CLOSED']

export async function runOverdueCheck(db = pool, asOf = new Date()) {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const created = await client.query(
      `WITH due AS (
         SELECT g.id AS grievance_id, g.sla_rule_id,
           1 + (SELECT count(*) FROM unnest(sr.escalate_after_hours) h
                WHERE $1::timestamptz >= g.sla_deadline_at + make_interval(hours => h))::int AS level,
           g.sla_deadline_at AS triggered_at, NULL::uuid AS resolution_attempt_id, 'DEPARTMENT_SLA'::text AS kind
         FROM grievances g JOIN sla_rules sr ON sr.id = g.sla_rule_id
         WHERE g.sla_deadline_at <= $1::timestamptz AND g.sla_stopped_at IS NULL
           AND g.status IN ('ASSIGNED', 'IN_PROGRESS')
         UNION ALL
         SELECT d.grievance_id, g.sla_rule_id,
           1 + (SELECT count(*) FROM unnest(sr.escalate_after_hours) h
                WHERE $1::timestamptz >= d.followup_deadline_at + make_interval(hours => h))::int AS level,
           d.followup_deadline_at AS triggered_at, d.resolution_attempt_id, 'DISPUTE_FOLLOWUP'::text AS kind
         FROM disputes d JOIN grievances g ON g.id = d.grievance_id JOIN sla_rules sr ON sr.id = g.sla_rule_id
         WHERE d.followup_deadline_at <= $1::timestamptz AND d.followup_completed_at IS NULL
         UNION ALL
         SELECT g.id AS grievance_id, g.sla_rule_id,
           1 AS level,
           ra.submitted_at + interval '24 hours' AS triggered_at,
           ra.id AS resolution_attempt_id, 'VERIFICATION_REMINDER'::text AS kind
         FROM resolution_attempts ra JOIN grievances g ON g.id = ra.grievance_id
         WHERE ra.status = 'SUBMITTED' AND g.status = 'AWAITING_CITIZEN_VERIFICATION'
           AND ra.submitted_at + interval '24 hours' <= $1::timestamptz
       )
       INSERT INTO escalations (grievance_id, sla_rule_id, resolution_attempt_id, level, kind, triggered_at)
       SELECT grievance_id, sla_rule_id, resolution_attempt_id, level, kind, triggered_at FROM due
       ON CONFLICT DO NOTHING
       RETURNING id, kind, grievance_id`,
      [asOf],
    )
    const reminderGrievanceIds = [...new Set(created.rows.filter((row) => row.kind === 'VERIFICATION_REMINDER').map((row) => row.grievance_id))]
    if (reminderGrievanceIds.length) {
      await client.query(
        `INSERT INTO notifications (recipient_user_id, grievance_id, type, payload)
         SELECT g.citizen_id, g.id, 'VERIFICATION_REMINDER',
           jsonb_build_object('trackingId', g.tracking_id, 'title', 'Please verify the resolution',
             'body', g.tracking_id || ' is still waiting for your verification.')
         FROM grievances g WHERE g.id = ANY($1::uuid[])`,
        [reminderGrievanceIds],
      )
    }
    const closed = await client.query(
      `UPDATE escalations e SET status = 'CLOSED', resolved_at = GREATEST($1::timestamptz, e.triggered_at)
       WHERE e.status IN ('OPEN', 'ACKNOWLEDGED') AND NOT (
         (e.kind = 'DEPARTMENT_SLA' AND EXISTS (
           SELECT 1 FROM grievances g
           WHERE g.id = e.grievance_id AND g.sla_deadline_at <= $1::timestamptz
             AND g.sla_stopped_at IS NULL AND g.status IN ('ASSIGNED', 'IN_PROGRESS')))
         OR
         (e.kind = 'DISPUTE_FOLLOWUP' AND EXISTS (
           SELECT 1 FROM disputes d
           WHERE d.resolution_attempt_id = e.resolution_attempt_id AND d.grievance_id = e.grievance_id
             AND d.followup_deadline_at <= $1::timestamptz AND d.followup_completed_at IS NULL))
         OR
         (e.kind = 'VERIFICATION_REMINDER' AND EXISTS (
           SELECT 1 FROM resolution_attempts ra JOIN grievances g ON g.id = ra.grievance_id
           WHERE ra.id = e.resolution_attempt_id AND ra.grievance_id = e.grievance_id
             AND ra.status = 'SUBMITTED' AND g.status = 'AWAITING_CITIZEN_VERIFICATION'))
       )
       RETURNING id`,
      [asOf],
    )
    await client.query('COMMIT')
    return { created: created.rowCount, closed: closed.rowCount, checkedAt: new Date(asOf).toISOString() }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

function escalationRow(row) {
  return {
    id: row.id,
    grievanceId: row.grievance_id,
    trackingId: row.tracking_id,
    title: row.title,
    category: row.category,
    department: row.department,
    grievanceStatus: row.grievance_status,
    kind: row.kind,
    level: row.level,
    status: row.status,
    triggeredAt: row.triggered_at,
    resolvedAt: row.resolved_at,
    createdAt: row.created_at,
  }
}

export async function listEscalations({ limit, offset, status }, db = pool) {
  const values = []
  let where = ''
  if (status) {
    values.push(status)
    where = `WHERE e.status = $${values.length}`
  }
  const count = await db.query(`SELECT count(*)::int AS total FROM escalations e ${where}`, values)
  values.push(limit, offset)
  const rows = await db.query(
    `SELECT e.id, e.grievance_id, e.kind, e.level, e.status, e.triggered_at, e.resolved_at, e.created_at,
       g.tracking_id, g.title, g.category, g.status AS grievance_status, d.name AS department
     FROM escalations e
     JOIN grievances g ON g.id = e.grievance_id
     LEFT JOIN departments d ON d.id = COALESCE(g.department_id, g.target_department_id)
     ${where}
     ORDER BY (e.status IN ('OPEN', 'ACKNOWLEDGED')) DESC, e.triggered_at DESC, e.created_at DESC
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  )
  return { items: rows.rows.map(escalationRow), total: count.rows[0].total, limit, offset }
}
