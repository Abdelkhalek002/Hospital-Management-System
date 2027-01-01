import * as queue from "../repositories/notification.repository.js";
import { Email, sendTransferNotificationMail } from "./email.service.js";
import { cairoDay } from "../jobs/calendar.js";
import * as data from "../jobs/notification/notification-data.js";

const retryDelays = [15, 30, 60, 120, 240];

export function notificationFailure(error, attempts, maxRetries = retryDelays.length) {
  const response = Number(error?.responseCode);
  const permanent = (response >= 500 && response < 600) || (!response && error?.code === "EENVELOPE");
  const delay = retryDelays[attempts - 1];
  return permanent || attempts > maxRetries || !delay
    ? ["failed", permanent ? "smtp_permanent" : "retry_limit"]
    : ["retry", "delivery_error", delay];
}

function portal(path) {
  if (!/^\/(?![\/\\])[^\\\r\n]*$/.test(path ?? "")) {
    throw new Error("Invalid notification portal path");
  }
  return new URL(path, process.env.CLIENT_URL || "http://localhost:3000").href;
}

async function deliver(item) {
  const { types } = data;
  if (item.type === types.assignment) {
    const recipient = await data.assignmentRecipient(item);
    if (!recipient) return false;
    await sendTransferNotificationMail(recipient, recipient);
    return true;
  }
  if (item.type === types.reminder) {
    if (item.context_key <= cairoDay()) return false;
    const recipient = await data.appointmentRecipient(item);
    if (!recipient) return false;
    await new Email(recipient, portal("/my-reservations"), null, {
      clinic: recipient.clinic_name ?? "—", appointmentDate: recipient.appointment_date,
    }).send("appointment-reminder", "تذكير بموعد الكشف الطبي غدًا");
    return true;
  }
  if (item.context_key !== cairoDay()) return false;
  const recipient = await data.staffRecipient(item);
  if (!recipient || !data.eligibleStaff(item.type, recipient)) return false;
  const summary = await data.alertSummary(item.type);
  if (!Number(summary.count)) return false;
  const isTransfer = item.type === types.transfer;
  const path = isTransfer ? process.env.TRANSFER_ALERT_PATH : process.env.DOCUMENT_REVIEW_ALERT_PATH;
  await new Email(recipient, portal(path), null, summary).send(
    isTransfer ? "pending-transfer-alert" : "pending-document-alert",
    isTransfer ? "تنبيه بوجود طلبات تحويل معلقة" : "تنبيه بوجود مستندات طلاب بانتظار المراجعة",
  );
  return true;
}

export async function deliverNotification(id) {
  const item = await queue.claimNotification(id);
  if (!item) return "skipped";
  const configured = process.env.NOTIFICATION_MAX_RETRIES;
  const parsed = Number(configured);
  const maxRetries = configured && Number.isInteger(parsed) && parsed >= 0 ? Math.min(parsed, 5) : 5;
  if (item.attempts > maxRetries + 1) {
    await queue.finishNotification(item, "failed", "retry_limit");
    return "failed";
  }

  let outcome;
  try {
    outcome = [await deliver(item) ? "sent" : "cancelled"];
  } catch (error) {
    outcome = notificationFailure(error, item.attempts, maxRetries);
  }
  await queue.finishNotification(item, ...outcome);
  if (outcome[0] === "failed") console.error("[Notifications] Permanently failed", { id, code: outcome[1] });
  return outcome[0];
}
