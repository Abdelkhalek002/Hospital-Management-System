import { query } from "../../config/db-helpers.js";
import { cairoDay } from "../calendar.js";

export async function flagOverdueReservations(now = new Date()) {
  let flagged = 0;
  while (true) {
    const result = await query(`UPDATE reservations SET is_overdue = 1
      WHERE status = 'تحت الانتظار' AND exam_type <> 'طواريْ' AND date < ? AND is_overdue = 0
      ORDER BY id LIMIT 100`, [cairoDay(now)]);
    flagged += result.affectedRows;
    if (result.affectedRows < 100) return { flagged };
  }
}
