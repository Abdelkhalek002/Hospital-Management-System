import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { assertCalls, mockRepository, stubMethods } from "../../helpers/mocks.js";

const date = "2030-01-01T10:00:00Z";
const row = { id: 5, date, status: "تحت الانتظار" };
const repo = stubMethods({
  findByDate: async () => Array(19).fill(row),
  countByUserAndDate: async () => 0,
  create: async () => 5,
  findById: async () => row,
  findByIdWithClinic: async () => [row],
  update: async () => {},
  delete: async () => 1,
  accept: async () => true,
  decline: async () => true,
  getUserReservations: async () => ({ data: [{ ...row }], totalPages: 4 }),
  getAllAdminReservations: async () => ({ data: [{ ...row }], totalPages: 4 }),
});
const users = stubMethods({ findById: async () => ({ id: 7 }) });
const db = stubMethods({ queryOne: async () => ({ id: 7 }) });
const audit = stubMethods({ recordAuditLog: () => {} });
mockRepository(import.meta.resolve("../../../modules/reservation/reservation.repository.js"), repo);
mockRepository(import.meta.resolve("../../../modules/user/user.repository.js"), {});
mockRepository(import.meta.resolve("../../../repositories/base.repository.js"), users);
mock.module(import.meta.resolve("../../../config/db-helpers.js"), { namedExports: db });
mock.module(import.meta.resolve("../../../utils/audit-log.js"), { namedExports: audit });
const service = await import("../../../modules/reservation/reservation.service.js");
const { createRequestValidator } = await import("../../../modules/reservation/reservation.validator.js");

beforeEach((t) => {
  // Midnight in Cairo, while UTC is still on the previous day.
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2029-12-31T22:00:00Z") });
});

test("the booking request validator reports a past date as a client error", async () => {
  const req = { body: { clinic_id: 2, date: "2029-12-31" } };
  const next = (error) => {
    if (error) throw error;
  };
  await assert.rejects(async () => {
    for (const middleware of createRequestValidator) await middleware(req, {}, next);
  }, { statusCode: 400, message: /today or a future date/ });
});

for (const invalidDate of ["2029-12-31", "2029-12-31T21:59:59Z", "2030-02-30", "invalid", null]) {
  test(`rejects creation and rescheduling for invalid or past date ${invalidDate}`, async () => {
    const input = { clinic_id: 2, date: invalidDate };
    await assert.rejects(service.createReservation(7, input), { statusCode: 400 });
    await assert.rejects(service.updateReservation(5, input), { statusCode: 400 });
    assertCalls(repo.findByDate);
    assertCalls(repo.create);
    assertCalls(repo.update);
  });
}

test("allows today in Cairo and future dates for booking and rescheduling", async () => {
  for (const value of ["2030-01-01", "2029-12-31T22:00:00Z", "2030-01-02"]) {
    const input = { clinic_id: 2, date: value };
    assert.equal(await service.createReservation(7, input), 5);
    assert.equal(await service.updateReservation(5, input), 5);
  }
});

test("creates a pending booking at 19 reservations", async () => {
  assert.equal(await service.createReservation(7, { clinic_id: 2, date }), 5);
  assertCalls(repo.countByUserAndDate, [7, date]);
  assertCalls(repo.create, [{
    user_id: 7, student_id: 7, clinic_id: 2, date, examType: "كشف جديد", status: "تحت الانتظار",
  }]);
});

test("blocks the 21st booking and a second booking for the same user on the same day", async () => {
  repo.findByDate.mock.mockImplementationOnce(async () => Array(20).fill(row));
  await assert.rejects(service.createReservation(7, { clinic_id: 2, date }), { statusCode: 400 });
  assertCalls(repo.countByUserAndDate);
  repo.countByUserAndDate.mock.mockImplementationOnce(async () => 1);
  await assert.rejects(service.createReservation(7, { clinic_id: 2, date }), { statusCode: 429 });
  assertCalls(repo.create);
});

test("a booking requires an existing user", async () => {
  users.findById.mock.mockImplementationOnce(async () => null);
  await assert.rejects(service.createReservation(99, { clinic_id: 2, date }), { statusCode: 400 });
  assertCalls(repo.create);
});

test("acceptance and rejection dispatch to the right operations", async () => {
  assert.equal(await service.isAccepted(5, "true"), true);
  assert.equal(await service.isAccepted(5, false), false);
  await assert.rejects(service.isAccepted(5, "pending"), { statusCode: 400 });
  assertCalls(repo.accept, [5]);
  assertCalls(repo.decline, [5]);
});

test("gets and updates a reservation and rejects missing records", async () => {
  assert.deepEqual(await service.getReservationById(5), [row]);
  assert.equal(await service.updateReservation(5, { status: "مقبول" }), 5);
  assert.equal(repo.update.mock.calls[0].arguments[1].status, "مقبول");
  repo.findByIdWithClinic.mock.mockImplementationOnce(async () => []);
  repo.findById.mock.mockImplementationOnce(async () => null);
  await assert.rejects(service.getReservationById(99), { statusCode: 404 });
  await assert.rejects(service.updateReservation(99, {}), { statusCode: 404 });
  assert.equal(repo.update.mock.callCount(), 1);
});

test("cancellation deletes pending reservations and preserves accepted ones", async () => {
  repo.findById.mock.mockImplementationOnce(async () => ({ ...row, status: "مقبول" }));
  await assert.rejects(service.cancelReservation(5), { statusCode: 400 });
  assertCalls(repo.delete);
  assert.equal(await service.cancelReservation(5), 1);
  assertCalls(repo.delete, [5]);
  repo.findById.mock.mockImplementationOnce(async () => null);
  await assert.rejects(service.cancelReservation(99), { statusCode: 404 });
  assertCalls(repo.delete, [5]);
});

test("lists return pagination and format appointment time in Cairo", async () => {
  const expected = { totalPages: 4, currentPage: 2, results: [{ ...row, date: "1/1/2030, 12:00:00 PM" }] };
  assert.equal(service.formatCairoTime(date), expected.results[0].date);
  assert.deepEqual(await service.getMyReservations({ student_id: 7, page: 2, limit: 10 }), expected);
  assertCalls(repo.getUserReservations, [{ user_id: 7, page: 2, limit: 10 }]);
  assert.deepEqual(await service.getAllAdminReservations({ user_id: 7, page: 2, limit: 10 }), expected);
  assert.equal(repo.getAllAdminReservations.mock.calls[0].arguments[0].userId, 7);
  assert.deepEqual(await service.getAllEmergencyReservations({ page: 2, limit: 10 }), expected);
  assert.deepEqual(repo.getAllAdminReservations.mock.calls[1].arguments[0], {
    page: 2, limit: 10, searchKey: "", examType: "طواريْ", month: null, year: null,
  });
});

test("links an emergency reservation by national ID and accepts it", async () => {
  assert.equal(await service.createEmergencyReservation({
    national_id: 29901011234567, patient_name: "Test Patient", date,
  }, { id: 3 }), 5);
  assert.deepEqual(db.queryOne.mock.calls[0].arguments[1], ["29901011234567"]);
  assertCalls(repo.create, [{
    user_id: 7, patient_name: "Test Patient", national_id: "29901011234567",
    phone_number: null, clinic_id: null, date, examType: "طواريْ", status: "مقبول",
  }]);
  assert.equal(audit.recordAuditLog.mock.calls[0].arguments[0].entityId, 5);
});

test("retrieves, updates and deletes emergency reservations with an audit record", async () => {
  assert.deepEqual(await service.getEmergencyReservationById(5), [row]);
  await service.updateEmergencyReservation(5, { patientName: "Updated Patient" }, { id: 3 });
  await service.deleteEmergencyReservation(5, { id: 3 });
  assert.equal(repo.update.mock.calls[0].arguments[1].patient_name, "Updated Patient");
  assertCalls(repo.delete, [5]);
  assert.equal(audit.recordAuditLog.mock.callCount(), 2);
  assert.deepEqual(audit.recordAuditLog.mock.calls.map(({ arguments: [event] }) => event.entityId), [5, 5]);
});

test("missing emergency reservations cannot be updated or deleted", async () => {
  repo.findById.mock.mockImplementation(async () => null);
  await assert.rejects(service.updateEmergencyReservation(99, {}, { id: 3 }), { statusCode: 404 });
  await assert.rejects(service.deleteEmergencyReservation(99, { id: 3 }), { statusCode: 404 });
  assertCalls(repo.update);
  assertCalls(repo.delete);
  assertCalls(audit.recordAuditLog);
});
