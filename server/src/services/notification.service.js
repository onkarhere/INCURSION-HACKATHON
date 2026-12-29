import { pool } from '../config/database.js'

export async function createNotification(client, { recipientId, grievanceId = null, type, payload = {} }) {
  if (!recipientId) return
  await client.query(
    `INSERT INTO notifications (recipient_user_id, grievance_id, type, payload)
     VALUES ($1, $2, $3, $4::jsonb)`,
    [recipientId, grievanceId, type, JSON.stringify(payload)],
  )
}

function notificationRow(row) {
  const payload = row.payload && typeof row.payload === 'object' ? row.payload : {}
  return {
    id: row.id,
    type: row.type,
    grievanceId: row.grievance_id,
    trackingId: payload.trackingId ?? null,
    title: payload.title ?? null,
    body: payload.body ?? null,
    createdAt: row.created_at,
    readAt: row.read_at,
    read: Boolean(row.read_at),
  }
}

export async function listNotifications(userId, { limit, offset }, db = pool) {
  const count = await db.query(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE read_at IS NULL)::int AS unread
     FROM notifications WHERE recipient_user_id = $1`,
    [userId],
  )
  const rows = await db.query(
    `SELECT id, grievance_id, type, payload, created_at, read_at
     FROM notifications WHERE recipient_user_id = $1
     ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    [userId, limit, offset],
  )
  return {
    items: rows.rows.map(notificationRow),
    total: count.rows[0].total,
    unread: count.rows[0].unread,
    limit,
    offset,
  }
}

export async function markNotificationRead(userId, notificationId, db = pool) {
  const result = await db.query(
    `UPDATE notifications SET read_at = COALESCE(read_at, now())
     WHERE id = $1 AND recipient_user_id = $2
     RETURNING id, grievance_id, type, payload, created_at, read_at`,
    [notificationId, userId],
  )
  return result.rowCount ? notificationRow(result.rows[0]) : null
}

export async function markAllNotificationsRead(userId, db = pool) {
  const result = await db.query(
    `UPDATE notifications SET read_at = now()
     WHERE recipient_user_id = $1 AND read_at IS NULL RETURNING id`,
    [userId],
  )
  return { updated: result.rowCount, unread: 0 }
}
