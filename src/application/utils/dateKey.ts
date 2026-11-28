import { format } from "date-fns";

/**
 * "yyyy-MM-dd" of a moment in the DEVICE's local time zone.
 *
 * Appointments are stored as UTC ISO strings. Cutting the string at "T" gives
 * the UTC day, which is the wrong day for evenings in zones behind UTC
 * (22:00 in UTC-3 is already tomorrow in UTC). Always use this to decide
 * which day an appointment belongs to.
 */
export function localDateKey(value: string | Date): string {
  return format(typeof value === "string" ? new Date(value) : value, "yyyy-MM-dd");
}

/** Start of the local day containing `now`, and the start of the next one. */
export function localDayRange(now: Date = new Date()): { start: Date; end: Date } {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
}
