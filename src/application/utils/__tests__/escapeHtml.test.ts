import { escapeHtml } from "../escapeHtml";

describe("escapeHtml", () => {
  it("escapes the five characters that matter in HTML", () => {
    expect(escapeHtml(`<a href="x">Tom & 'Jerry'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;",
    );
  });

  it("escapes the ampersand first, so nothing is escaped twice", () => {
    expect(escapeHtml("&lt;")).toBe("&amp;lt;");
  });

  it("leaves normal text, accents and symbols alone", () => {
    expect(escapeHtml("José Muñoz – $12,50 ✓")).toBe("José Muñoz – $12,50 ✓");
  });

  it("turns null and undefined into empty text", () => {
    expect(escapeHtml(null)).toBe("");
    expect(escapeHtml(undefined)).toBe("");
  });

  it("accepts numbers", () => {
    expect(escapeHtml(12.5)).toBe("12.5");
  });
});
