import { randomUUID } from "node:crypto";
import { query, queryOne } from "../config/db-helpers.js";

export async function enqueueNotification(item, connection) {
  const { type, recipientType, recipientId, entityId = null, context } = item;
  const key = [type, recipientType, recipientId, entityId ?? "-", context].join(":");
  const sql = `INSERT INTO notifications
      (type, recipient_type, recipient_id, entity_id, context_key, deduplication_key, next_retry_at)
    VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
    ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`;
  const params = [type, recipientType, recipientId, entityId, context, key];
  const result = connection ? (await connection.execute(sql, params))[0] : await query(sql, params);
  return result.insertId;
}

const due = `((status IN ('pending', 'retry') AND next_retry_at <= UTC_TIMESTAMP())
  OR (status = 'processing' AND locked_until <= UTC_TIMESTAMP()))`;

export const dueNotifications = (afterId) => query(
  `SELECT id FROM notifications WHERE id > ? AND ${due} ORDER BY id LIMIT 100`, [afterId],
);

export async function claimNotification(id) {
  const token = randomUUID();
  const result = await query(
    `UPDATE notifications SET status = 'processing', attempts = attempts + 1, lock_token = ?,
      locked_until = UTC_TIMESTAMP() + INTERVAL 10 MINUTE, updated_at = UTC_TIMESTAMP()
      WHERE id = ? AND ${due}`, [token, id],
  );
  if (!result.affectedRows) return null;
  return queryOne("SELECT * FROM notifications WHERE id = ? AND lock_token = ?", [id, token]);
}

export function finishNotification(item, status, error = null, delayMinutes = null) {
  return query(
    `UPDATE notifications SET status = ?, last_error = ?,
      next_retry_at = CASE WHEN ? IS NULL THEN NULL ELSE UTC_TIMESTAMP() + INTERVAL ? MINUTE END,
      sent_at = CASE WHEN ? = 'sent' THEN UTC_TIMESTAMP() ELSE sent_at END,
      locked_until = NULL, lock_token = NULL, updated_at = UTC_TIMESTAMP()
      WHERE id = ? AND lock_token = ?`,
    [status, error, delayMinutes, delayMinutes, status, item.id, item.lock_token],
  );
}
