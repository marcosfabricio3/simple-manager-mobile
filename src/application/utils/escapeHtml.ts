/**
 * Makes text safe to put inside HTML. Client names, service names and report
 * titles are typed by people: without this, a name like "<b>" or "A & B" breaks
 * the page and a tag like <img> or <script> gets interpreted.
 */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
