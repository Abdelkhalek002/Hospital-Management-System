const cairoDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Cairo" });

export const cairoDay = (now = new Date()) => cairoDate.format(now);

export function nextDay(day) {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
