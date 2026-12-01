/** Older versions saved this text as the phone of a client without one. */
export const LEGACY_NO_PHONE = "Sin teléfono";

/** The real phone, or "" when the client has none (including the old placeholder). */
export function realPhone(phone?: string | null): string {
  return !phone || phone === LEGACY_NO_PHONE ? "" : phone;
}
