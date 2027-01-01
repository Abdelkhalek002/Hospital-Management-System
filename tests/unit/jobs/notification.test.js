import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { assertCalls, stubMethods } from "../../helpers/mocks.js";

const queue = stubMethods({ claimNotification: async () => null, finishNotification: async () => {} });
const data = stubMethods({
  appointmentRecipient: async () => null, assignmentRecipient: async () => ({ email: "student@example.test" }),
  staffRecipient: async () => null, alertSummary: async () => ({ count: 0 }), eligibleStaff: () => false,
});
const send = stubMethods({ sendTransferNotificationMail: async () => {} });
const types = { assignment: "hospital_assignment", reminder: "appointment_reminder" };
mock.module(import.meta.resolve("../../../repositories/notification.repository.js"), { namedExports: queue });
mock.module(import.meta.resolve("../../../jobs/notification/notification-data.js"), { namedExports: { ...data, types } });
mock.module(import.meta.resolve("../../../services/email.service.js"), { namedExports: { ...send, Email: class {} } });
const { deliverNotification, notificationFailure } = await import("../../../services/notification.service.js");

test("delivery skips a claim owned by another worker", async () => {
  assert.equal(await deliverNotification(5), "skipped");
  assertCalls(queue.finishNotification);
});

test("delivery sends a hospital assignment and marks it sent after SMTP returns", async () => {
  const item = { type: types.assignment, id: 5, lock_token: "worker", attempts: 1 };
  queue.claimNotification.mock.mockImplementationOnce(async () => item);
  assert.equal(await deliverNotification(5), "sent");
  assert.equal(send.sendTransferNotificationMail.mock.callCount(), 1);
  assertCalls(queue.finishNotification, [item, "sent"]);
});

test("transient SMTP failures remain queued", async () => {
  const item = { type: types.assignment, id: 5, lock_token: "worker", attempts: 1 };
  queue.claimNotification.mock.mockImplementationOnce(async () => item);
  send.sendTransferNotificationMail.mock.mockImplementationOnce(async () => { throw new Error("timeout"); });
  assert.equal(await deliverNotification(5), "retry");
  assertCalls(queue.finishNotification, [item, "retry", "delivery_error", 15]);
});

test("an appointment reminder is stale once its Cairo date begins", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2029-12-31T22:00:00Z") });
  const item = { type: types.reminder, id: 5, context_key: "2030-01-01", attempts: 1 };
  queue.claimNotification.mock.mockImplementationOnce(async () => item);
  assert.equal(await deliverNotification(5), "cancelled");
  assertCalls(data.appointmentRecipient);
  assertCalls(queue.finishNotification, [item, "cancelled"]);
});

test("retry policy backs off and stops after five retries or permanent errors", () => {
  for (const [index, delay] of [15, 30, 60, 120, 240].entries()) {
    assert.deepEqual(notificationFailure({ responseCode: 451 }, index + 1), ["retry", "delivery_error", delay]);
  }
  assert.deepEqual(notificationFailure(new Error(), 6), ["failed", "retry_limit"]);
  assert.deepEqual(notificationFailure({ responseCode: 550 }, 1), ["failed", "smtp_permanent"]);
});
