import { cairoDay } from "../calendar.js";
import { activeStaff, alertSummary, eligibleStaff } from "./notification-data.js";
import { enqueueNotification } from "../../repositories/notification.repository.js";
import { deliverNotification } from "../../services/notification.service.js";

export async function sendAlertDigest(type, now = new Date()) {
  const summary = await alertSummary(type);
  const totals = {};
  if (!Number(summary.count)) return totals;
  let afterId = 0;
  const context = cairoDay(now);
  while (true) {
    const admins = await activeStaff(afterId);
    for (const admin of admins) {
      afterId = admin.id;
      if (!eligibleStaff(type, admin)) continue;
      const id = await enqueueNotification({ type, recipientType: "admin", recipientId: admin.id, context });
      const status = await deliverNotification(id);
      totals[status] = (totals[status] ?? 0) + 1;
    }
    if (admins.length < 100) return totals;
  }
}
