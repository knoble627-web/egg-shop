// Nairobi is UTC+3 all year (no daylight saving), so fixed-offset dates are safe.
const nairobiToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi" }).format(new Date());
const add = (d: string, n: number) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
export type Period = { key: string; label: string; from: string; toExcl: string; fromIso: string; toIso: string };
export const PERIODS = [["today", "Today"], ["yesterday", "Yesterday"], ["week", "This week"], ["month", "This month"], ["lastmonth", "Last month"], ["custom", "Custom"]] as const;

export function resolvePeriod(key?: string, from?: string, to?: string): Period {
  const today = nairobiToday();
  let a = today, b = add(today, 1), label = "Today"; // [a, b)
  const dow = new Date(today + "T00:00:00Z").getUTCDay();
  const monthStart = today.slice(0, 8) + "01";
  if (key === "yesterday") { a = add(today, -1); b = today; label = "Yesterday"; }
  else if (key === "week") { a = add(today, -((dow + 6) % 7)); b = add(today, 1); label = "This week"; }
  else if (key === "month") { a = monthStart; b = add(today, 1); label = "This month"; }
  else if (key === "lastmonth") { const prevEnd = add(monthStart, -1); a = prevEnd.slice(0, 8) + "01"; b = monthStart; label = "Last month"; }
  else if (key === "custom" && from && to && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to) { a = from; b = add(to, 1); label = `${from} to ${to}`; }
  else key = "today";
  return { key: key ?? "today", label, from: a, toExcl: b, fromIso: `${a}T00:00:00+03:00`, toIso: `${b}T00:00:00+03:00` };
}
export const todayNairobi = nairobiToday;
