import "./setup.js";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import app from "../../app.js";
import db from "../../config/db.js";
import { flagOverdueReservations } from "../../jobs/reservation/flag-overdue-reservations.job.js";
import { claimNotification, enqueueNotification, finishNotification } from "../../repositories/notification.repository.js";
import { updateReservation } from "../../modules/reservation/reservation.service.js";
import { signToken } from "../../modules/auth/jwt.service.js";
import { withJobLock } from "../../services/scheduler.service.js";
import { cairoDay, nextDay } from "../../jobs/calendar.js";
import { remindAppointments } from "../../jobs/reservation/appointment-reminder.job.js";
import { alertPendingTransfers } from "../../jobs/transfer/pending-transfer-alert.job.js";
import { alertPendingDocuments } from "../../jobs/user/pending-document-review.job.js";
import { cleanupExpiredOtps } from "../../jobs/auth/cleanup-expired-otps.job.js";
import { assignHospital } from "../../modules/transfer/transfer.service.js";

after(() => db.end());

test("overdue pending reservations surface through the staff API and clear on reschedule", async (t) => {
  const name = `cron-${randomUUID()}`;
  const [admin] = await db.execute("INSERT INTO admins (username, email, password, role) VALUES (?, ?, 'unused', 'SUPER_ADMIN')",
    [name, `${name}@example.test`]);
  t.after(async () => {
    await db.execute("DELETE FROM reservations WHERE patient_name = ?", [name]);
    await db.execute("DELETE FROM admins WHERE id = ?", [admin.insertId]);
  });
  const fixture = async (exam, status, date) => {
    const [row] = await db.execute("INSERT INTO reservations (patient_name, exam_type, status, date) VALUES (?, ?, ?, ?)",
      [name, exam, status, date]);
    return row.insertId;
  };
  const past = await fixture("كشف جديد", "تحت الانتظار", "2020-01-01");
  const today = await fixture("كشف جديد", "تحت الانتظار", cairoDay());
  const oldAccepted = await fixture("كشف جديد", "مقبول", "2020-01-01");
  const oldEmergency = await fixture("طواريْ", "تحت الانتظار", "2020-01-01");
  await flagOverdueReservations();

  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, "listening");
  const token = signToken({ id: admin.insertId, email: `${name}@example.test`, role: "SUPER_ADMIN" });
  const root = `http://127.0.0.1:${server.address().port}/api/v1/reservations`;
  const request = async (path) => {
    const response = await fetch(root + path, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(response.status, 200);
    return response.json();
  };
  const list = await request(`?searchKey=${name}&status=pending&is_overdue=true`);
  assert.deepEqual(list.results.map(({ id, is_overdue }) => [id, is_overdue]), [[past, true]]);
  const other = await request(`?searchKey=${name}&is_overdue=false`);
  assert.deepEqual(new Set(other.results.map(({ id }) => id)), new Set([today, oldAccepted, oldEmergency]));
  assert.equal((await request(`/${past}`)).data.is_overdue, true);
  await updateReservation(past, { date: nextDay(cairoDay()) });
  assert.equal((await request(`/${past}`)).data.is_overdue, false);
});

test("the queue deduplicates inserts and fences concurrent or expired claims", async (t) => {
  const context = randomUUID();
  t.after(() => db.execute("DELETE FROM notifications WHERE context_key = ?", [context]));
  const notification = { type: "hospital_assignment", recipientType: "user", recipientId: 1, entityId: 1, context };
  const ids = await Promise.all([enqueueNotification(notification), enqueueNotification(notification)]);
  assert.equal(ids[0], ids[1]);
  const claims = await Promise.all(ids.map(claimNotification));
  const [winner] = claims.filter(Boolean);
  assert.equal(claims.filter(Boolean).length, 1);
  await db.execute("UPDATE notifications SET locked_until = UTC_TIMESTAMP() - INTERVAL 1 SECOND WHERE id = ?", [ids[0]]);
  const newClaim = await claimNotification(ids[0]);
  assert.equal(newClaim.attempts, 2);
  assert.equal((await finishNotification(winner, "sent")).affectedRows, 0);
  assert.equal((await finishNotification(newClaim, "retry", "delivery_error", 15)).affectedRows, 1);
  assert.equal(await claimNotification(ids[0]), null);
});

test("the scheduler lock excludes another worker and releases ownership", async () => {
  const name = randomUUID();
  assert.equal(await withJobLock(db, name, async () => {
    const second = await withJobLock(db, name, () => "unexpected");
    assert.equal(second, undefined);
    return "first";
  }), "first");
  assert.equal(await withJobLock(db, name, () => "later"), "later");
});

test("eligible appointments, staff alerts and hospital assignment send through the persistent queue", async (t) => {
  const settings = {
    TRANSFER_ALERT_PATH: "/staff/transfers",
    DOCUMENT_REVIEW_ALERT_PATH: "/staff/documents",
    TRANSFER_ALERT_THRESHOLD_HOURS: "24",
    DOCUMENT_REVIEW_THRESHOLD_HOURS: "48",
  };
  const previous = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  Object.assign(process.env, settings);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const name = `cron-mail-${randomUUID()}`;
  const email = `${name}@example.test`;
  const insert = async (sql, values) => (await db.execute(sql, values))[0].insertId;
  const cleanups = [];
  const fixture = async (table, sql, values) => {
    const id = await insert(sql, values);
    cleanups.unshift(() => db.execute(`DELETE FROM ${table} WHERE id = ?`, [id]));
    return id;
  };
  t.after(async () => {
    for (const cleanup of cleanups) await cleanup();
  });
  const nationality = await fixture("nationality", "INSERT INTO nationality (nationality_name) VALUES (?)", [name]);
  const level = await fixture("levels", "INSERT INTO levels (level_name) VALUES (?)", [name]);
  const governorate = await fixture("governorates", "INSERT INTO governorates (gov_name) VALUES (?)", [name]);
  const faculty = await fixture("faculties", "INSERT INTO faculties (faculty_name) VALUES (?)", [name]);
  const hospital = await fixture("external_hospitals", "INSERT INTO external_hospitals (hospital_name) VALUES (?)", [name]);
  const student = await fixture("users", `INSERT INTO users
    (username, email, password, national_id, nationality_id, level_id, gov_id, faculty_id, gender,
      birth_date, phone_number, user_image_path, national_id_path, fees_path, verified, documents_submitted_at)
    VALUES (?, ?, 'unused', '29801109999999', ?, ?, ?, ?, 'ذكر', '1998-01-10', '01000001119',
      'profile.jpg', 'id.jpg', 'fees.pdf', 1, UTC_TIMESTAMP() - INTERVAL 48 HOUR)`,
    [name, email, nationality, level, governorate, faculty]);
  const staff = async (role, suffix) => fixture("admins",
    "INSERT INTO admins (username, email, password, role) VALUES (?, ?, 'unused', ?)",
    [name + suffix, `${name}-${suffix}@example.test`, role]);
  const clerk = await staff("TRANSFER_CLERK", "clerk");
  const reviewer = await staff("COUNTER", "reviewer");
  const observer = await staff("OBSERVER", "observer");
  cleanups.unshift(() => db.execute(`DELETE FROM notifications
    WHERE (recipient_type = 'user' AND recipient_id = ?)
    OR (recipient_type = 'admin' AND recipient_id IN (?, ?, ?))`, [student, clerk, reviewer, observer]));

  await fixture("reservations", "INSERT INTO reservations (user_id, exam_type, status, date) VALUES (?, 'كشف جديد', 'مقبول', ?)",
    [student, nextDay(cairoDay())]);
  const referred = await fixture("reservations", "INSERT INTO reservations (user_id, status) VALUES (?, 'محول')", [student]);
  const transfer = await fixture("transfers", `INSERT INTO transfers (reservation_id, transfer_reason, created_at)
    VALUES (?, 'test transfer', NOW() - INTERVAL 24 HOUR)`, [referred]);

  for (let pass = 0; pass < 2; pass += 1) {
    await remindAppointments();
    await alertPendingTransfers();
    await alertPendingDocuments();
  }
  await assignHospital(transfer, { hospital_id: hospital });
  await assignHospital(transfer, { hospital_id: hospital });
  const [notifications] = await db.execute(`SELECT type, recipient_id, status, attempts FROM notifications
    WHERE (recipient_type = 'user' AND recipient_id = ?)
    OR (recipient_type = 'admin' AND recipient_id IN (?, ?, ?)) ORDER BY type`, [student, clerk, reviewer, observer]);
  assert.deepEqual(notifications, [
    { type: "appointment_reminder", recipient_id: student, status: "sent", attempts: 1 },
    { type: "hospital_assignment", recipient_id: student, status: "sent", attempts: 1 },
    { type: "pending_documents", recipient_id: reviewer, status: "sent", attempts: 1 },
    { type: "pending_transfer", recipient_id: clerk, status: "sent", attempts: 1 },
  ]);
});

test("scheduled OTP cleanup removes expired and consumed codes from both tables", async (t) => {
  const tables = ["email_verification_otps", "password_reset_otps"];
  const key = randomUUID();
  const expired = `${key}-expired@example.test`;
  const used = `${key}-used@example.test`;
  const valid = `${key}-valid@example.test`;
  t.after(async () => {
    for (const table of tables) await db.execute(`DELETE FROM ${table} WHERE email IN (?, ?, ?)`, [expired, used, valid]);
  });
  for (const table of tables) {
    await db.execute(`INSERT INTO ${table} (email, otp_hash, expires_at, used) VALUES
      (?, 'dummy', NOW() - INTERVAL 1 HOUR, 0),
      (?, 'dummy', NOW() + INTERVAL 1 HOUR, 1),
      (?, 'dummy', NOW() + INTERVAL 1 HOUR, 0)`, [expired, used, valid]);
  }
  await cleanupExpiredOtps();
  for (const table of tables) {
    const [rows] = await db.execute(`SELECT email FROM ${table} WHERE email IN (?, ?, ?)`, [expired, used, valid]);
    assert.deepEqual(rows, [{ email: valid }]);
  }
});
