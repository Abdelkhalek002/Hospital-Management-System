import { query, queryOne } from "../../config/db-helpers.js";
import { nextDay } from "../calendar.js";
import { permissions, rolePermissions } from "../../utils/permissions.js";

export const types = Object.freeze({
  reminder: "appointment_reminder",
  transfer: "pending_transfer",
  documents: "pending_documents",
  assignment: "hospital_assignment",
});

export function alertThreshold(type) {
  const key = type === types.transfer ? "TRANSFER_ALERT_THRESHOLD_HOURS" : "DOCUMENT_REVIEW_THRESHOLD_HOURS";
  const hours = Number(process.env[key]);
  return Number.isSafeInteger(hours) && hours > 0 ? hours : type === types.transfer ? 24 : 48;
}

export const eligibleStaff = (type, admin) => {
  const granted = rolePermissions[admin.role] ?? [];
  return admin.status === "active" && Boolean(admin.email) && (
    type === types.transfer ? admin.role === "TRANSFER_CLERK" :
      granted.includes("*") || granted.includes(permissions.USERS_WRITE)
  );
};

export const activeStaff = (afterId) => query(
  "SELECT id, role, status, email FROM admins WHERE status = 'active' AND id > ? ORDER BY id LIMIT 100",
  [afterId],
);

export function alertSummary(type) {
  const hours = alertThreshold(type);
  if (type === types.transfer) {
    return queryOne(`SELECT COUNT(*) AS count, COALESCE(MAX(TIMESTAMPDIFF(HOUR, created_at, NOW())), 0) AS oldest
      FROM transfers WHERE status = 'pending' AND hospital_id IS NULL
      AND created_at <= NOW() - INTERVAL ? HOUR`, [hours]);
  }
  return queryOne(`SELECT COUNT(*) AS count FROM users
    WHERE document_status = 'pending' AND verified = 1
    AND documents_submitted_at <= UTC_TIMESTAMP() - INTERVAL ? HOUR`, [hours]);
}

const appointmentConditions = `r.status = 'مقبول' AND r.exam_type <> 'طواريْ'
  AND r.date >= ? AND r.date < ? AND u.verified = 1 AND u.email <> ''`;

export function nextAppointments(day, afterId) {
  return query(`SELECT r.id, r.user_id FROM reservations r JOIN users u ON u.id = r.user_id
    WHERE ${appointmentConditions} AND r.id > ? ORDER BY r.id LIMIT 100`, [day, nextDay(day), afterId]);
}

export function appointmentRecipient(item) {
  return queryOne(`SELECT u.email, u.username, c.clinic_name,
      DATE_FORMAT(r.date, '%Y-%m-%d %H:%i') AS appointment_date
    FROM reservations r JOIN users u ON u.id = r.user_id LEFT JOIN clinics c ON c.id = r.clinic_id
    WHERE ${appointmentConditions} AND r.id = ? AND u.id = ?`,
    [item.context_key, nextDay(item.context_key), item.entity_id, item.recipient_id]);
}

export const staffRecipient = (item) => queryOne(
  "SELECT id, email, username, role, status FROM admins WHERE id = ?", [item.recipient_id],
);

export function assignmentRecipient(item) {
  return queryOne(`SELECT u.email, u.username, h.hospital_name, t.transfer_reason, t.notes
    FROM transfers t JOIN reservations r ON r.id = t.reservation_id
    JOIN users u ON u.id = r.user_id JOIN external_hospitals h ON h.id = t.hospital_id
    WHERE t.id = ? AND t.assignment_version = ? AND t.status = 'completed'
      AND u.id = ? AND u.email <> ''`, [item.entity_id, item.context_key, item.recipient_id]);
}
