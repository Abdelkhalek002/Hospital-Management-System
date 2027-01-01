import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { assertCalls, mockRepository, stubMethods } from "../../helpers/mocks.js";

const details = { id: 11, user_id: 7, email: "patient@example.test", patient_name: "Test Patient", transfer_reason: "Follow-up" };
const result = { data: [details], totalCount: 1 };
const repo = stubMethods({
  findByReservationId: async () => null,
  findById: async () => ({ id: 11 }),
  assignHospital: async (_id, _updates, _connection, version) => version,
  getTransferDetails: async () => details,
  index: async () => result,
  update: async () => details,
});
const base = stubMethods({ findById: async () => ({ hospital_name: "Test Hospital" }) });
const execute = stubMethods({ execute: async () => [{ insertId: 11 }] });
const db = stubMethods({ transaction: async (callback) => callback(execute) });
const delivery = stubMethods({ deliverNotification: async () => "sent" });
const queue = stubMethods({ enqueueNotification: async () => 18 });
mockRepository(import.meta.resolve("../../../modules/transfer/transfer.repository.js"), repo);
mockRepository(import.meta.resolve("../../../repositories/base.repository.js"), base);
mock.module(import.meta.resolve("../../../config/db.js"), { defaultExport: {} });
mock.module(import.meta.resolve("../../../config/db-helpers.js"), { namedExports: { ...db, query() {}, queryOne() {} } });
mock.module(import.meta.resolve("../../../services/notification.service.js"), { namedExports: delivery });
mock.module(import.meta.resolve("../../../repositories/notification.repository.js"), { namedExports: queue });
const service = await import("../../../modules/transfer/transfer.service.js");

test("initiation changes the reservation and inserts a pending transfer in one transaction", async () => {
  assert.deepEqual(await service.initiateTransfer({ reservation_id: 5, transfer_reason: "Follow-up" }), {
    transfer_id: 11, reservation_id: 5, status: "pending",
  });
  assert.equal(db.transaction.mock.callCount(), 1);
  const [update, insert] = execute.execute.mock.calls.map(({ arguments: args }) => args);
  assert.match(update[0], /UPDATE reservations SET status = 'محول'/);
  assert.deepEqual(update[1], [5]);
  assert.match(insert[0], /INSERT INTO transfers.*'pending'/);
  assert.deepEqual(insert[1], [5, "Follow-up", null]);
});

for (const [name, reservation, existing, statusCode] of [
  ["missing reservation", null, null, 404],
  ["rejected reservation", { status: "مرفوض" }, null, 400],
  ["already transferred reservation", { status: "محول" }, null, 409],
  ["duplicate transfer", { status: "تحت الانتظار" }, details, 409],
]) {
  test(`initiation blocks ${name} before a transaction starts`, async () => {
    base.findById.mock.mockImplementationOnce(async () => reservation);
    repo.findByReservationId.mock.mockImplementationOnce(async () => existing);
    await assert.rejects(service.initiateTransfer({ reservation_id: 5 }), { statusCode });
    assertCalls(db.transaction);
  });
}

test("initiation propagates an insert failure from the transaction", async () => {
  const failure = new Error("insert failed");
  execute.execute.mock.mockImplementationOnce(async () => { throw failure; }, 1);
  await assert.rejects(service.initiateTransfer({ reservation_id: 5 }), failure);
  assert.equal(execute.execute.mock.callCount(), 2);
  assertCalls(delivery.deliverNotification);
});

test("assignment accepts a reservation ID and emails the transfer recipient", async () => {
  repo.findById.mock.mockImplementationOnce(async () => null);
  repo.findByReservationId.mock.mockImplementationOnce(async () => ({ id: 11 }));
  assert.deepEqual(await service.assignHospital(5, { hospital_id: 2, notes: "Scheduled" }), details);
  const [, , , context] = repo.assignHospital.mock.calls[0].arguments;
  assert.match(context, /^[\da-f-]{36}$/);
  assertCalls(repo.assignHospital, [11, { hospital_id: 2, notes: "Scheduled" }, execute, context]);
  assertCalls(queue.enqueueNotification, [{
    type: "hospital_assignment", recipientType: "user", recipientId: 7, entityId: 11, context,
  }, execute]);
  assertCalls(delivery.deliverNotification, [18]);
});

test("assignment rejects an unknown hospital without updating or notifying", async () => {
  base.findById.mock.mockImplementationOnce(async () => null);
  await assert.rejects(service.assignHospital(11, { hospital_id: 99 }), { statusCode: 404 });
  assertCalls(repo.assignHospital);
  assertCalls(delivery.deliverNotification);
});

test("requires reservation, transfer and hospital IDs to refer to valid records", async () => {
  await assert.rejects(service.initiateTransfer({}), { statusCode: 400 });
  await assert.rejects(service.assignHospital(11, {}), { statusCode: 400 });
  repo.findById.mock.mockImplementationOnce(async () => null);
  await assert.rejects(service.assignHospital(99, { hospital_id: 2 }), { statusCode: 404 });
  assertCalls(repo.assignHospital);
  assertCalls(db.transaction);
});

test("assignment still returns the transfer if notification fails", async (t) => {
  t.mock.method(console, "error", () => {});
  delivery.deliverNotification.mock.mockImplementationOnce(async () => { throw new Error("Delivery unavailable"); });
  assert.deepEqual(await service.assignHospital(11, { hospital_id: 2 }), details);
  assert.equal(repo.assignHospital.mock.callCount(), 1);
});

test("lists transfers using pagination and status filters", async () => {
  const filters = { page: 2, limit: 10, searchKey: "patient", status: "pending" };
  assert.deepEqual(await service.getTransferred(filters), result);
  assertCalls(repo.index, [filters]);
});

test("reads and updates transfers and reports missing IDs", async () => {
  assert.deepEqual(await service.getTransferById(11), details);
  assert.deepEqual(await service.updateTransfer(11, { notes: "updated" }), details);
  assertCalls(repo.update, [11, { notes: "updated" }]);
  repo.getTransferDetails.mock.mockImplementationOnce(async () => null);
  repo.findById.mock.mockImplementationOnce(async () => null);
  await assert.rejects(service.getTransferById(99), { statusCode: 404 });
  await assert.rejects(service.updateTransfer(99, {}), { statusCode: 404 });
  assert.equal(repo.update.mock.callCount(), 1);
});

test("updating a transfer cannot set an unknown hospital", async () => {
  base.findById.mock.mockImplementationOnce(async () => null);
  await assert.rejects(service.updateTransfer(11, { hospital_id: 99 }), { statusCode: 404 });
  assertCalls(repo.update);
});
