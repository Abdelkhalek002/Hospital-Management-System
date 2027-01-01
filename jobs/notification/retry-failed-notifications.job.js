import { dueNotifications } from "../../repositories/notification.repository.js";
import { deliverNotification } from "../../services/notification.service.js";

export async function retryFailedNotifications() {
  const totals = {};
  let afterId = 0;
  while (true) {
    const rows = await dueNotifications(afterId);
    for (const { id } of rows) {
      afterId = id;
      const status = await deliverNotification(id);
      totals[status] = (totals[status] ?? 0) + 1;
    }
    if (rows.length < 100) return totals;
  }
}
