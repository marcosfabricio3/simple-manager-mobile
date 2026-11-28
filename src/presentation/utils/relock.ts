/** How long the app may be out of sight before it asks for the fingerprint/PIN again. */
export const RELOCK_AFTER_MS = 30_000;

/**
 * Should the lock come back after the user returned to the app?
 *
 * Leaving for a moment (share sheet, file picker, a permission dialog, copying a
 * phone number from another app) must not lock the app and ask again each time.
 *
 * @param leftAt When the app went out of sight (ms), or null if it did not.
 * @param now    The current time (ms).
 */
export function shouldRelock(
  leftAt: number | null,
  now: number,
  graceMs: number = RELOCK_AFTER_MS,
): boolean {
  if (leftAt === null) return false;
  return now - leftAt >= graceMs;
}
