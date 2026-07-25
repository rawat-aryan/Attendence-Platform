/** The API stores and returns UTC; the admin reads everything in the tenant's
 *  timezone (§2.5). Intl does the conversion, so no date library. */

/** YYYY-MM-DD for "now" in `tz`. en-CA is the locale that formats that way. */
export const todayIn = (tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());

/** The calendar day an instant falls on, in `tz`. Same format as todayIn, so
 *  the two can be compared directly to answer "did this happen today?". */
export const dayIn = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));

export const timeIn = (iso: string | null, tz: string) =>
  iso
    ? new Intl.DateTimeFormat("en-GB", {
        timeZone: tz,
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso))
    : "—";

export const dateTimeIn = (iso: string | null, tz: string) =>
  iso
    ? new Intl.DateTimeFormat("en-GB", {
        timeZone: tz,
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso))
    : "—";

/** Minutes stay integers end to end (§8) — this only formats them. */
export const hoursMinutes = (minutes: number) =>
  `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** "2 min ago" for the live feed, where recency matters more than the clock
 *  time. Falls back to days; anything older than that shows as a date anyway. */
export function agoFrom(iso: string | null, now: number = Date.now()) {
  if (!iso) return "";
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return relative.format(Math.round(seconds), "second");
  if (abs < 3600) return relative.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return relative.format(Math.round(seconds / 3600), "hour");
  return relative.format(Math.round(seconds / 86400), "day");
}
