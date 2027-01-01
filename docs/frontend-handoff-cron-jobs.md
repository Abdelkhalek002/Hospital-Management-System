# Frontend handoff for scheduled jobs

## Reservation screens

The API adds `is_overdue` as a boolean to student and staff reservation list items and details. A past scheduled reservation awaiting review keeps its existing status, `تحت الانتظار`, and receives the overdue flag after the scheduled job runs.

```ts
interface Reservation {
  id: number
  status: string
  date: string
  is_overdue?: boolean
}
```

Treat a missing flag as false while backend versions are mixed. Keep using the existing date field and formatter. The sample below includes only the fields relevant to the badge.

```json
{"id":125,"status":"تحت الانتظار","is_overdue":true}
```

| Endpoint | Access | Flag location |
|---|---|---|
| GET /api/v1/reservations | Staff with `reservations:read` | `results[]` |
| GET /api/v1/reservations/:id | Staff with `reservations:read` | `data.is_overdue` |
| GET /api/v1/Myreservations | Signed-in student | `results[]` |
| GET /api/v1/Myreservations/:student_id/:medicEx_id | Approved signed-in student | Reservation detail object |

### Staff reservations

- Add the badge **متأخر** alongside the existing status when `is_overdue === true`. Provide a text label as well as color.
- Add **الحجوزات المتأخرة** as a filter. Send `is_overdue=true` for overdue items and omit the parameter for all items. `is_overdue=false` explicitly selects non-overdue items.
- Keep the existing search, status filters, `page`, and `limit`. Reset to page 1 when changing this filter and refresh after a status change or reschedule.
- Use **لا توجد حجوزات متأخرة** for an empty overdue list. Keep the current action permissions.

```http
GET /api/v1/reservations?status=pending&is_overdue=true&page=1&limit=10
```

List responses retain `totalPages`, `currentPage`, and `results`.

### Student reservations

- Show **لقد تجاوز حجزك الموعد المحدد ولا يزال قيد المراجعة. يرجى التواصل مع إدارة المستشفى أو إعادة جدولة الحجز.** when an item is overdue.
- Keep existing actions. Use today's date in `Africa/Cairo` as the minimum selectable date and surface the API's HTTP 400 response for invalid or past dates.

## Email links

The backend sends appointment reminders, hospital assignment messages, and staff alerts by email. The frontend only needs to ensure the target pages and login redirects work.

| Email | Destination |
|---|---|
| Appointment reminder and hospital assignment | `/my-reservations` |
| Pending transfer digest | Existing staff transfer route configured in `TRANSFER_ALERT_PATH` |
| Pending document digest | Existing document review route configured in `DOCUMENT_REVIEW_ALERT_PATH` |

All destinations use `CLIENT_URL`. Supply the actual staff paths to backend deployment. Verify that authenticated recipients land on the intended page, unauthenticated recipients can sign in and continue, and route permissions are preserved.

## Acceptance checklist

- [ ] The badge and pending status appear together in the staff list, and the student message renders correctly in RTL.
- [ ] Filtering combines with search and pagination, including the empty state.
- [ ] Rescheduling or transitioning out of pending clears the badge after refresh.
- [ ] Missing flags are treated as false and past dates are rejected using Cairo's calendar.
- [ ] All email links work for their intended roles after sign-in.
