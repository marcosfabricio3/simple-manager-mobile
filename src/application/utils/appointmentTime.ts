/** When an appointment ends. */
export function appointmentEnd(a: { date: string; durationMinutes: number }): Date {
  return new Date(new Date(a.date).getTime() + a.durationMinutes * 60_000);
}

/**
 * Pending = not cancelled, not completed and not over yet.
 * Nothing in the app marks an attended or paid appointment as "completed",
 * so the stored status alone would call old appointments pending forever.
 */
export function isStillPending(
  a: { status: string; date: string; durationMinutes: number },
  now: Date = new Date(),
): boolean {
  return a.status === "pending" && appointmentEnd(a) >= now;
}
