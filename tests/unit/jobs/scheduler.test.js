import assert from "node:assert/strict";
import { mock, test } from "node:test";

mock.module(import.meta.resolve("../../../config/db.js"), { defaultExport: {} });
const { initializeScheduler, withJobLock, dailyRunIsDue } = await import("../../../services/scheduler.service.js");

test("global disable prevents jobs from acquiring connections", async (t) => {
  const getConnection = t.mock.fn();
  const scheduler = initializeScheduler({}, { getConnection });
  await scheduler.stop();
  assert.equal(getConnection.mock.callCount(), 0);
});

test("bad schedules and missing staff routes skip affected jobs", async (t) => {
  const getConnection = t.mock.fn();
  const report = t.mock.method(console, "error", () => {});
  const scheduler = initializeScheduler({
    CRON_JOBS_ENABLED: "true", AUDIT_LOG_CLEANUP_ENABLED: "false",
    OTP_CLEANUP_ENABLED: "true", OTP_CLEANUP_CRON: "bad",
    TRANSFER_ALERT_ENABLED: "true",
  }, { getConnection });
  await scheduler.stop();
  assert.equal(getConnection.mock.callCount(), 0);
  assert.equal(report.mock.callCount(), 2);
});

test("a lost lock skips the job and an acquired lock is released after failure", async (t) => {
  const run = t.mock.fn(async () => { throw new Error("job failed"); });
  const execute = t.mock.fn(async (sql) => [[{ acquired: Number(sql.includes("GET_LOCK")) }]]);
  const release = t.mock.fn();
  const pool = { getConnection: async () => ({ execute, release }) };
  execute.mock.mockImplementationOnce(async () => [[{ acquired: 0 }]]);
  await withJobLock(pool, "test", run);
  assert.equal(run.mock.callCount(), 0);
  await assert.rejects(withJobLock(pool, "test", run), /job failed/);
  assert.match(execute.mock.calls.at(-1).arguments[0], /RELEASE_LOCK/);
  assert.equal(release.mock.callCount(), 2);
});

test("daily catch-up compares the configured time on the current local day", () => {
  assert.equal(dailyRunIsDue("15 18 * * *", "Africa/Cairo", new Date("2030-01-01T16:14:00Z")), false);
  assert.equal(dailyRunIsDue("15 18 * * *", "Africa/Cairo", new Date("2030-01-01T16:15:00Z")), true);
  assert.equal(dailyRunIsDue("15 18 2 * *", "Africa/Cairo", new Date("2030-01-01T20:00:00Z")), false);
});
