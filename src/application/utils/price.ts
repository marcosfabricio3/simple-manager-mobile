/**
 * Reads a price typed by a person.
 *
 * `parseFloat("12,50")` is 12: it stops at the comma and says nothing. In
 * Spanish the comma IS the decimal mark, so prices were silently cut.
 *
 * Rules (money has at most 2 decimals):
 *  - "12,5" "12,50" "12.50" are 12.5 / 12.5 / 12.5.
 *  - With both marks, the last one is the decimal: "1.234,50" and "1,234.50" are 1234.5.
 *  - A single mark followed by exactly 3 digits is a thousands mark: "1.500" and
 *    "1,500" are 1500 (a price with 3 decimals does not exist). "0,125" is not.
 *  - More than 2 decimals, letters, signs and exponents are rejected.
 *
 * Returns null when the text is not a valid price. Never NaN, never negative.
 */
export function parsePrice(input: string): number | null {
  const text = input.trim().replace(/^\$\s*/, "").replace(/\s/g, "");
  if (!/^[.,]?\d[\d.,]*$/.test(text)) return null;

  const lastSep = Math.max(text.lastIndexOf("."), text.lastIndexOf(","));
  if (lastSep === -1) return Number(text);

  const sep = text[lastSep];
  const other = sep === "." ? "," : ".";
  const before = text.slice(0, lastSep);
  const after = text.slice(lastSep + 1);
  const sepCount = text.split(sep).length - 1;
  const hasOther = text.includes(other);

  // Only thousands marks, in well-formed groups of 3: "1.234", "12.500", "1.234.567".
  // A leading 0 is not a thousands group, and "12,345,67" is just malformed.
  if (!hasOther && /^[1-9]\d{0,2}([.,]\d{3})+$/.test(text)) {
    return Number(text.replace(/[.,]/g, ""));
  }

  // The last mark is the decimal point. Seeing it twice ("1.2.3,4.5") is ambiguous.
  if (sepCount > 1) return null;
  if (after.length > 2) return null;

  const integer = before.replace(/[.,]/g, "") || "0";
  const value = Number(after ? `${integer}.${after}` : integer);
  return Number.isFinite(value) ? value : null;
}

/**
 * An optional price field: empty means "no custom price" (null). Anything else
 * must be a valid price, otherwise it throws `invalidMessage` so the form can
 * show it, instead of quietly saving a wrong amount.
 */
export function parseOptionalPrice(
  input: string | undefined,
  invalidMessage: string,
): number | null {
  if (!input || !input.trim()) return null;

  const price = parsePrice(input);
  if (price === null) throw new Error(invalidMessage);
  return price;
}

/**
 * Shows an amount without hiding cents: 12 -> "12", 12.5 -> "12.50".
 * (`toFixed(0)` turned $12.50 into $13, so rows no longer added up to the total.)
 */
export function formatMoney(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}
