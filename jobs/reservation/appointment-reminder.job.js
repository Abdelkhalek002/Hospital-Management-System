import { cairoDay, nextDay } from "../calendar.js";
import { nextAppointments, types } from "../notification/notification-data.js";
import { enqueueNotification } from "../../repositories/notification.repository.js";
import { deliverNotification } from "../../services/notification.service.js";

export async function remindAppointments(now = new Date()) {
  const context = nextDay(cairoDay(now));
  const totals = {};
  let afterId = 0;
  while (true) {
    const rows = await nextAppointments(context, afterId);
    for (const row of rows) {
      afterId = row.id;
      const id = await enqueueNotification({
        type: types.reminder, recipientType: "user", recipientId: row.user_id,
        entityId: row.id, context,
      });
      const status = await deliverNotification(id);
      totals[status] = (totals[status] ?? 0) + 1;
    }
    if (rows.length < 100) return totals;
  }
}
