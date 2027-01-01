import { purgeOldLogs } from "../../modules/log/log.service.js";

export async function cleanupAuditLogs() {
  return { deleted: await purgeOldLogs(process.env.AUDIT_LOG_RETENTION_DAYS) };
}
