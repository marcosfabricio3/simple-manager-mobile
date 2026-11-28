import { AppointmentWithDetails } from "@/src/domain/entities/Appointment";
import { translations } from "@/src/presentation/translations/translations";
import { buildReportHtml } from "../PdfReportService";

jest.mock("expo-print", () => ({ printToFileAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));

const t = translations.es;

const appointment = (overrides: Partial<AppointmentWithDetails> = {}): AppointmentWithDetails => ({
  id: "a1",
  clientId: "c1",
  clientName: "Ana Pérez",
  clientIsNew: false,
  date: new Date(2026, 5, 10, 10, 0).toISOString(),
  durationMinutes: 60,
  status: "completed",
  paymentStatus: "paid",
  paymentMethod: "cash",
  seriesId: "s",
  recurrence: "none",
  isFacturado: true,
  createdAt: "x",
  updatedAt: "x",
  isDeleted: false,
  services: [{ id: "s1", name: "Corte", price: 100, color: "#000" }],
  totalPrice: 100,
  ...overrides,
});

describe("buildReportHtml", () => {
  describe("text typed by people", () => {
    const hostile = appointment({
      clientName: `<img src=x onerror="alert(1)"> & Co`,
      services: [{ id: "s1", name: `Tinte <script>x()</script>`, price: 10, color: "#000" }],
      totalPrice: 10,
    });

    it("escapes client names, service names and the title", () => {
      const html = buildReportHtml([hostile], `A&B <script>alert(1)</script>`, t);

      expect(html).not.toContain("<img src=x");
      expect(html).not.toContain("<script>");
      expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; Co");
      expect(html).toContain("Tinte &lt;script&gt;x()&lt;/script&gt;");
      expect(html).toContain("A&amp;B &lt;script&gt;alert(1)&lt;/script&gt;");
    });

    it("keeps ordinary names readable, accents included", () => {
      const html = buildReportHtml([appointment({ clientName: "José Muñoz" })], "Caja", t);

      expect(html).toContain("<td>José Muñoz</td>");
    });
  });

  describe("input list", () => {
    it("does not reorder the list it was given", () => {
      const older = appointment({ id: "older", date: new Date(2026, 0, 1).toISOString() });
      const newer = appointment({ id: "newer", date: new Date(2026, 5, 1).toISOString() });
      const list = [older, newer];

      buildReportHtml(list, "Caja", t);

      expect(list.map((a) => a.id)).toEqual(["older", "newer"]);
    });

    it("shows the newest first", () => {
      const older = appointment({ clientName: "Older", date: new Date(2026, 0, 1).toISOString() });
      const newer = appointment({ clientName: "Newer", date: new Date(2026, 5, 1).toISOString() });

      const html = buildReportHtml([older, newer], "Caja", t);

      expect(html.indexOf("Newer")).toBeLessThan(html.indexOf("Older"));
    });
  });

  describe("money", () => {
    const halves = [
      appointment({ id: "1", totalPrice: 12.5 }),
      appointment({ id: "2", totalPrice: 12.5 }),
    ];

    it("shows cents instead of rounding them away", () => {
      const html = buildReportHtml(halves, "Caja", t);

      expect(html).toContain("<td>$12.50</td>");
      expect(html).not.toContain("<td>$13</td>");
    });

    it("rows add up to the total", () => {
      const html = buildReportHtml(halves, "Caja", t);

      expect(html).toContain(`${t.statistics.grandTotal}:</span>`);
      expect(html).toContain("$25</span>");
    });

    it("leaves whole amounts without decimals", () => {
      expect(buildReportHtml([appointment()], "Caja", t)).toContain("<td>$100</td>");
    });

    it("does not count cancelled appointments in the totals", () => {
      const html = buildReportHtml(
        [appointment({ totalPrice: 100 }), appointment({ status: "cancelled", totalPrice: 999 })],
        "Caja",
        t,
      );

      expect(html).toContain("$100</span>");
      expect(html).not.toContain("$1099");
    });
  });
});
