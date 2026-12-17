export function gp(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n)} gp`;
}
export function pct(n: number | null | undefined) {
  if (n == null) return "—";
  return `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
}
export function qty(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n) || n <= 0) return "—";
  return Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n);
}
export function windowLabel(h: number, len = 6) {
  const hh = String(h).padStart(2, "0"),
    end = String((h + len) % 24).padStart(2, "0");
  return `${hh}:00–${end}:00 UTC`;
}
export function countdown(entryHour: number | null, now: number) {
  if (entryHour == null || !now) return "Updating clock…";
  const nowDate = new Date(now),
    start = Date.UTC(
      nowDate.getUTCFullYear(),
      nowDate.getUTCMonth(),
      nowDate.getUTCDate(),
      entryHour,
    );
  const end = start + 6 * 3600000;
  let first = start;
  if (first <= now && now < end) return "WINDOW OPEN";
  if (now >= end) first += 86400000;
  const minutes = Math.ceil((first - now) / 60000);
  const h = Math.floor(minutes / 60),
    m = minutes % 60;
  if (h > 0 && m > 0) return `IN ${h}h ${String(m).padStart(2, "0")}m`;
  if (h > 0) return `IN ${h}h`;
  return `IN ${m}m`;
}
export function hours(x: number | null) {
  if (x == null || !Number.isFinite(x)) return "—";
  return Number.isInteger(x) ? `${x}h` : `${x.toFixed(1)}h`;
}
export function quoteTime(timestamp: number | null | undefined) {
  if (timestamp == null || timestamp <= 0) return "—";
  return `${new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(timestamp * 1000))} UTC`;
}
