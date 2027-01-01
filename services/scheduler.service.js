import { CronJob, CronTime } from "cron";
import pool from "../config/db.js";
import { cleanupExpiredOtps } from "../jobs/auth/cleanup-expired-otps.job.js";
import { cleanupAuditLogs } from "../jobs/log/audit-log-cleanup.job.js";
import { flagOverdueReservations } from "../jobs/reservation/flag-overdue-reservations.job.js";
import { remindAppointments } from "../jobs/reservation/appointment-reminder.job.js";
import { alertPendingTransfers } from "../jobs/transfer/pending-transfer-alert.job.js";
import { alertPendingDocuments } from "../jobs/user/pending-document-review.job.js";
import { retryFailedNotifications } from "../jobs/notification/retry-failed-notifications.job.js";

const jobs = [
  ["OTP_CLEANUP", "*/15 * * * *", cleanupExpiredOtps, () => true],
  ["OVERDUE_RESERVATIONS", "5 0 * * *", flagOverdueReservations, () => true],
  ["APPOINTMENT_REMINDER", "0 18 * * *", remindAppointments, "daily"],
  ["TRANSFER_ALERT", "0 * * * *", alertPendingTransfers],
  ["DOCUMENT_REVIEW_ALERT", "0 9 * * *", alertPendingDocuments, "daily"],
  ["NOTIFICATION_RETRY", "*/15 * * * *", retryFailedNotifications, () => true],
  ["AUDIT_LOG_CLEANUP", "0 2 * * *", cleanupAuditLogs],
];

export async function withJobLock(pool, name, run) {
  const connection = await pool.getConnection();
  let acquired = false;
  try {
    // Advisory locks are server-wide, so scope them to the selected database.
    const [[row]] = await connection.execute(
      "SELECT GET_LOCK(SHA2(CONCAT(DATABASE(), ':hospital:', ?), 256), 0) AS acquired", [name],
    );
    acquired = row.acquired === 1;
    if (acquired) return await run();
  } finally {
    try {
      if (acquired) await connection.execute(
        "SELECT RELEASE_LOCK(SHA2(CONCAT(DATABASE(), ':hospital:', ?), 256))", [name],
      );
      connection.release();
    } catch (error) {
      connection.destroy();
      throw error;
    }
  }
}

const alertPaths = { TRANSFER_ALERT: "TRANSFER_ALERT_PATH", DOCUMENT_REVIEW_ALERT: "DOCUMENT_REVIEW_ALERT_PATH" };

export function dailyRunIsDue(schedule, timeZone, now = new Date()) {
  // Compare calendar times in the scheduler timezone without relying on the host timezone.
  const localDate = new Intl.DateTimeFormat("sv-SE", { timeZone }).format(now);
  const localTime = new Intl.DateTimeFormat("en-GB", {
    timeZone, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).format(now);
  const midnight = Date.parse(`${localDate}T00:00:00Z`);
  const first = new CronTime(schedule, "UTC").getNextDateFrom(new Date(midnight - 1000), "UTC");
  return first.toMillis() <= Date.parse(`${localDate}T${localTime}Z`);
}

export function initializeScheduler(env = process.env, database = pool) {
  const handles = [];
  const running = new Set();
  let closing = false;
  const stop = async () => {
    closing = true;
    await Promise.all(handles.map((handle) => handle.stop()));
    await Promise.allSettled([...running]);
  };
  if (env.CRON_JOBS_ENABLED !== "true") return { stop };

  for (const [name, defaultSchedule, run, catchUp] of jobs) {
    if ((env[`${name}_ENABLED`] ?? (name === "AUDIT_LOG_CLEANUP" ? "true" : "false")) !== "true") continue;
    const cronTime = env[`${name}_CRON`] || defaultSchedule;
    const path = env[alertPaths[name]];
    if (alertPaths[name] && !/^\/(?![\/\\])[^\\]*$/.test(path ?? "")) {
      console.error(`[Scheduler] ${name} requires a portal path in ${alertPaths[name]}`);
      continue;
    }
    let inProgress = false;
    const tick = () => {
      if (closing || inProgress) return;
      inProgress = true;
      const started = Date.now();
      const execution = withJobLock(database, name, () => run())
        .then((result) => {
          if (result) console.log("[Scheduler] Completed", { name, ms: Date.now() - started, ...result });
        })
        .catch(() => console.error("[Scheduler] Job failed", { name, ms: Date.now() - started }))
        .finally(() => {
          inProgress = false;
          running.delete(execution);
        });
      running.add(execution);
      return execution;
    };
    try {
      const timeZone = env.CRON_TIMEZONE || "Africa/Cairo";
      const catchUpDue = catchUp === "daily" ? dailyRunIsDue(cronTime, timeZone) : Boolean(catchUp);
      const handle = CronJob.from({
        cronTime, onTick: tick, start: true, waitForCompletion: true,
        timeZone,
      });
      handles.push(handle);
      console.log("[Scheduler] Registered", { name, cronTime });
      if (catchUpDue) void tick();
    } catch {
      console.error("[Scheduler] Invalid schedule or timezone", { name });
    }
  }
  return { stop };
}
