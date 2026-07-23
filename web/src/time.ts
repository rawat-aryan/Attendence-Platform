/** The API stores and returns UTC; the admin reads everything in the tenant's
 *  timezone (§2.5). Intl does the conversion, so no date library. */

/** YYYY-MM-DD for "now" in `tz`. en-CA is the locale that formats that way. */
export const todayIn = (tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());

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
