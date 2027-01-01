import assert from "node:assert/strict";
import { test } from "node:test";
import { assertCalls, mockRepository, stubMethods } from "../../helpers/mocks.js";
import { AuditAction, AuditActionLabels } from "../../../utils/audit-actions.js";

const log = { id: 9, admin_id: 3, admin_name: 'أحمد, "Admin"', action: AuditAction.AUTH_ADMIN_LOGIN_FAILED };
const page = { data: [log], totalCount: 1 };
const repo = stubMethods({
  findLogs: async () => page,
  findById: async () => log,
  findByAdminId: async () => [log],
  findAllForExport: async () => [log],
  deleteOlderThanDays: async () => 4,
});
mockRepository(import.meta.resolve("../../../modules/log/log.repository.js"), repo);
const service = await import("../../../modules/log/log.service.js");

test("lists activity with default pagination and explicit filters", async () => {
  assert.deepEqual(await service.getLogs(), page);
  const filters = { page: 2, limit: 5, adminId: 3, action: log.action, status: "FAILED", from: "2029-01-01", to: "2029-01-31" };
  assert.deepEqual(await service.getLogs(filters), page);
  assertCalls(repo.findLogs,
    [{ page: 1, limit: 10, adminId: null, action: null, status: null, from: null, to: null }],
    [filters],
  );
});

test("retrieves a log and admin history and reports missing entries", async () => {
  assert.deepEqual(await service.getLogById(9), log);
  assert.deepEqual(await service.getLog(3), [log]);
  assertCalls(repo.findByAdminId, [3]);
  repo.findById.mock.mockImplementationOnce(async () => null);
  await assert.rejects(service.getLogById(99), { statusCode: 404 });
});

test("lists audit action codes and their labels", () => {
  const actions = service.getLogActions();
  assert.equal(actions.length, Object.keys(AuditAction).length);
  assert.ok(actions.some(({ key, action, label }) =>
    key === "AUTH_ADMIN_LOGIN_FAILED" &&
    action === log.action &&
    label === AuditActionLabels[log.action],
  ));
});

test("CSV export forwards filters and preserves Arabic, commas, quotes and empty fields", async () => {
  const filters = { adminId: 3 };
  const csv = await service.exportLogsAsCsv(filters);
  assertCalls(repo.findAllForExport, [filters]);
  const [header, line] = csv.split("\r\n");
  assert.equal(header, "\uFEFFID,Admin ID,Admin Name,Action,Description,Entity Type,Entity ID,Status,IP Address,User Agent,Created At");
  assert.equal(line, `9,3,"أحمد, ""Admin""","${log.action}",,,,"SUCCESS",,,`);
});

test("retention defaults to 90 days and clamps negative input to one day", async () => {
  assert.equal(await service.purgeOldLogs(), 4);
  await service.purgeOldLogs("invalid");
  await service.purgeOldLogs("30");
  await service.purgeOldLogs(-5);
  assertCalls(repo.deleteOlderThanDays, [90], [90], [30], [1]);
});
