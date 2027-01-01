import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { assertCalls, mockRepository, stubMethods } from "../../helpers/mocks.js";
import { user } from "../../helpers/fixtures.js";

const repo = stubMethods({
  findById: async () => user,
  getOne: async () => user,
  getAll: async () => [user],
  updateOne: async () => 1,
  existsByField: async () => false,
  updateDocumentStatus: async () => {},
});
const mail = stubMethods({
  sendDocumentApprovalMail: async () => {},
  sendDocumentRejectionMail: async () => {},
  sendUserDirectMail: async () => {},
});
mockRepository(import.meta.resolve("../../../modules/user/user.repository.js"), repo);
mockRepository(import.meta.resolve("../../../repositories/base.repository.js"), {});
mock.module(import.meta.resolve("../../../services/email.service.js"), { namedExports: mail });
const service = await import("../../../modules/user/user.service.js");

test("retrieves a profile and forwards list filters", async () => {
  assert.deepEqual(await service.get(7), user);
  assert.deepEqual(await service.getAll("username", "student", "pending", { page: 2 }), [user]);
  assertCalls(repo.getOne, [7]);
  assertCalls(repo.getAll, ["username", "student", "pending", { page: 2 }]);
});

test("profile updates skip an empty payload and return the current profile", async () => {
  assert.deepEqual(await service.updateMe(7, {}), user);
  assertCalls(repo.updateOne);
  const update = { username: "new-name" };
  assert.deepEqual(await service.updateMe(7, update), user);
  assertCalls(repo.updateOne, [7, update]);
});

test("admin updates reject duplicates and preserve a user's existing identifier", async () => {
  const data = { national_id: 29901011234567, phone_number: "01000000000" };
  repo.existsByField.mock.mockImplementation(async (field) => field === "national_id");
  await assert.rejects(service.update(7, data), /National ID already exists/);
  repo.findById.mock.mockImplementation(async () => ({ ...user, national_id: String(data.national_id) }));
  repo.existsByField.mock.mockImplementation(async () => true);
  await assert.rejects(service.update(7, data), /Phone number already exists/);
  assertCalls(repo.updateOne);
  repo.existsByField.mock.mockImplementation(async (field) => field === "national_id");
  assert.equal(await service.update(7, data), 1);
  assertCalls(repo.updateOne, [7, data]);
});

test("activation status is persisted as a numeric flag", async () => {
  assert.deepEqual(await service.setUserActiveStatus(7, true), user);
  await service.setUserActiveStatus(7, false);
  assertCalls(repo.updateOne, [7, { is_active: 1 }], [7, { is_active: 0 }]);
});

test("profile writes reject missing users", async () => {
  repo.findById.mock.mockImplementation(async () => null);
  await assert.rejects(service.updateMe(7, {}), { statusCode: 404 });
  await assert.rejects(service.update(7, {}), { statusCode: 404 });
  await assert.rejects(service.setUserActiveStatus(7, true), { statusCode: 404 });
  assertCalls(repo.updateOne);
});

test("approval requires a verified user and notifies them after review", async () => {
  repo.getOne.mock.mockImplementationOnce(async () => ({ ...user, verified: false }));
  await assert.rejects(service.approveDocuments(7, 3), { statusCode: 400 });
  assertCalls(repo.updateDocumentStatus);
  assertCalls(mail.sendDocumentApprovalMail);
  assert.deepEqual(await service.approveDocuments(7, 3), user);
  assertCalls(repo.updateDocumentStatus, [7, { status: "approved", reviewedBy: 3 }]);
  assertCalls(mail.sendDocumentApprovalMail, [user]);
});

test("rejection requires a reason and uses the trimmed text for storage and email", async () => {
  await assert.rejects(service.rejectDocuments(7, { reason: "  ", adminId: 3 }), { statusCode: 400 });
  assertCalls(repo.updateDocumentStatus);
  assertCalls(mail.sendDocumentRejectionMail);
  await service.rejectDocuments(7, { reason: "  Unreadable image  ", adminId: 3 });
  assertCalls(repo.updateDocumentStatus, [7, { status: "rejected", rejectionReason: "Unreadable image", reviewedBy: 3 }]);
  assertCalls(mail.sendDocumentRejectionMail, [user, "Unreadable image"]);
});

test("document resubmission requires a file and sets review status to pending", async () => {
  await assert.rejects(service.resubmitDocuments(7, {}), { statusCode: 400 });
  assertCalls(repo.updateOne);
  assertCalls(repo.updateDocumentStatus);
  assert.deepEqual(await service.resubmitDocuments(7, { fees_file: "receipt.pdf", is_active: true }), user);
  assertCalls(repo.updateOne, [7, { fees_path: "receipt.pdf" }]);
  assertCalls(repo.updateDocumentStatus, [7, { status: "pending" }]);
});

test("direct mail requires a message and trims the subject and body", async () => {
  await assert.rejects(service.sendMailMessage(7, { message: " " }), { statusCode: 400 });
  assertCalls(mail.sendUserDirectMail);
  assert.deepEqual(await service.sendMailMessage(7, { message: " Follow up ", subject: " Documents " }), user);
  assertCalls(mail.sendUserDirectMail, [user, "Follow up", "Documents"]);
});

test("missing profiles prevent document changes and direct email", async () => {
  repo.getOne.mock.mockImplementation(async () => null);
  await assert.rejects(service.approveDocuments(7, 3), { statusCode: 404 });
  await assert.rejects(service.rejectDocuments(7, { reason: "Unreadable", adminId: 3 }), { statusCode: 404 });
  await assert.rejects(service.resubmitDocuments(7, { fees_file: "receipt.pdf" }), { statusCode: 404 });
  await assert.rejects(service.sendMailMessage(7, { message: "Follow up" }), { statusCode: 404 });
  assertCalls(repo.updateOne);
  assertCalls(repo.updateDocumentStatus);
  for (const send of Object.values(mail)) assertCalls(send);
});

test("a notification failure keeps a completed document review", async (t) => {
  t.mock.method(console, "error", () => {});
  const fail = async () => { throw new Error("SMTP unavailable"); };
  mail.sendDocumentApprovalMail.mock.mockImplementationOnce(fail);
  mail.sendDocumentRejectionMail.mock.mockImplementationOnce(fail);
  assert.deepEqual(await service.approveDocuments(7, 3), user);
  assert.deepEqual(await service.rejectDocuments(7, { reason: "Unreadable", adminId: 3 }), user);
  assertCalls(repo.updateDocumentStatus,
    [7, { status: "approved", reviewedBy: 3 }],
    [7, { status: "rejected", rejectionReason: "Unreadable", reviewedBy: 3 }],
  );
  mail.sendUserDirectMail.mock.mockImplementationOnce(fail);
  await assert.rejects(service.sendMailMessage(7, { message: "Follow up" }), { statusCode: 500 });
});
