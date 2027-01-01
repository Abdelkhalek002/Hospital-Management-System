import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { assertCalls, mockRepository, stubMethods } from "../../helpers/mocks.js";

const queries = stubMethods({ query: async () => ({ affectedRows: 0 }) });
const verification = stubMethods({ cleanupConsumedAndExpiredOtps: async () => 0 });
const reset = stubMethods({ cleanupConsumedAndExpiredOtps: async () => 0 });
const data = stubMethods({
  nextAppointments: async () => [], activeStaff: async () => [], alertSummary: async () => ({ count: 0 }),
  eligibleStaff: (type, admin) => admin.role === (type === "transfer" ? "TRANSFER_CLERK" : "COUNTER"),
});
const queue = stubMethods({ enqueueNotification: async () => 19, dueNotifications: async () => [] });
const delivery = stubMethods({ deliverNotification: async () => "sent" });
const types = { transfer: "transfer", documents: "documents", reminder: "reminder" };
mock.module(import.meta.resolve("../../../config/db-helpers.js"), { namedExports: queries });
mockRepository(import.meta.resolve("../../../modules/auth/email-verification/email-verification.repository.js"), verification);
mockRepository(import.meta.resolve("../../../modules/auth/password-reset/password-reset.repository.js"), reset);
mock.module(import.meta.resolve("../../../jobs/notification/notification-data.js"), { namedExports: { ...data, types } });
mock.module(import.meta.resolve("../../../repositories/notification.repository.js"), { namedExports: queue });
mock.module(import.meta.resolve("../../../services/notification.service.js"), { namedExports: delivery });

const { cleanupExpiredOtps } = await import("../../../jobs/auth/cleanup-expired-otps.job.js");
const { flagOverdueReservations } = await import("../../../jobs/reservation/flag-overdue-reservations.job.js");
const { remindAppointments } = await import("../../../jobs/reservation/appointment-reminder.job.js");
const { alertPendingTransfers } = await import("../../../jobs/transfer/pending-transfer-alert.job.js");
const { alertPendingDocuments } = await import("../../../jobs/user/pending-document-review.job.js");
const { retryFailedNotifications } = await import("../../../jobs/notification/retry-failed-notifications.job.js");
const midnight = new Date("2029-12-31T22:00:00Z");

test("OTP maintenance batches both repositories and returns their counts", async () => {
  verification.cleanupConsumedAndExpiredOtps.mock.mockImplementationOnce(async () => 100);
  reset.cleanupConsumedAndExpiredOtps.mock.mockImplementationOnce(async () => 7);
  assert.deepEqual(await cleanupExpiredOtps(), { verification: 100, passwordReset: 7 });
  assertCalls(verification.cleanupConsumedAndExpiredOtps, [{ batch: true }], [{ batch: true }]);
});

test("overdue reservation updates use Cairo midnight and guarded batches", async () => {
  queries.query.mock.mockImplementationOnce(async () => ({ affectedRows: 100 }));
  queries.query.mock.mockImplementationOnce(async () => ({ affectedRows: 3 }), 1);
  assert.deepEqual(await flagOverdueReservations(midnight), { flagged: 103 });
  for (const { arguments: [sql, params] } of queries.query.mock.calls) {
    assert.match(sql, /status = 'تحت الانتظار'.*date < \?/);
    assert.match(sql, /LIMIT 100/);
    assert.deepEqual(params, ["2030-01-01"]);
  }
});

test("reminders queue appointments for tomorrow in Cairo", async () => {
  data.nextAppointments.mock.mockImplementationOnce(async () => [{ id: 5, user_id: 7 }]);
  assert.deepEqual(await remindAppointments(midnight), { sent: 1 });
  assertCalls(data.nextAppointments, ["2030-01-02", 0]);
  assertCalls(queue.enqueueNotification, [{
    type: "reminder", recipientType: "user", recipientId: 7, entityId: 5, context: "2030-01-02",
  }]);
});

test("staff jobs send one digest per eligible role and skip empty queues", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: midnight });
  assert.deepEqual(await alertPendingTransfers(), {});
  assertCalls(queue.enqueueNotification);
  data.alertSummary.mock.mockImplementation(async () => ({ count: 5 }));
  data.activeStaff.mock.mockImplementation(async () => [
    { id: 1, role: "TRANSFER_CLERK" }, { id: 2, role: "COUNTER" }, { id: 3, role: "OBSERVER" },
  ]);
  await alertPendingTransfers();
  await alertPendingDocuments();
  assertCalls(queue.enqueueNotification,
    [{ type: "transfer", recipientType: "admin", recipientId: 1, context: "2030-01-01" }],
    [{ type: "documents", recipientType: "admin", recipientId: 2, context: "2030-01-01" }],
  );
});

test("the retry job processes due IDs and reports delivery outcomes", async () => {
  queue.dueNotifications.mock.mockImplementationOnce(async () => [{ id: 1 }, { id: 2 }]);
  delivery.deliverNotification.mock.mockImplementationOnce(async () => "retry");
  assert.deepEqual(await retryFailedNotifications(), { retry: 1, sent: 1 });
  assertCalls(delivery.deliverNotification, [1], [2]);
});
