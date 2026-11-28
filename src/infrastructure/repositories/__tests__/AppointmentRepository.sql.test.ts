/**
 * Runs the repository's real SQL on a real SQLite database.
 */
import { encryptionService } from "@/src/application/services/EncryptionService";
import { Appointment } from "@/src/domain/entities/Appointment";
import { createTestDb, sqliteAvailable } from "@/src/testing/sqliteTestDb";
import { initDatabase } from "../../database/initDatabase";
import { AppointmentRepository } from "../AppointmentRepository";

const mockHolder: { db: any } = { db: null };

jest.mock("@/src/infrastructure/database/database", () => ({
  get db() {
    return mockHolder.db;
  },
}));
// jest.setup.ts makes every UUID identical; a real database needs unique ids.
jest.mock("@/src/application/utils/id", () => {
  let next = 0;
  return { generateId: () => `generated-${++next}` };
});
jest.mock("@/src/application/services/EncryptionService", () => ({
  encryptionService: { decrypt: jest.fn(async (value: string) => value) },
}));

const maybe = sqliteAvailable ? describe : describe.skip;

let counter = 0;
const appt = (overrides: Partial<Appointment> = {}): Appointment => ({
  id: `a${++counter}`,
  clientId: "c1",
  date: new Date().toISOString(),
  durationMinutes: 60,
  status: "pending",
  paymentStatus: "unpaid",
  seriesId: "series-x",
  recurrence: "none",
  isFacturado: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  isDeleted: false,
  ...overrides,
});

const MINUTE = 60_000;
const at = (offsetMinutes: number, base = new Date()) =>
  new Date(base.getTime() + offsetMinutes * MINUTE).toISOString();

maybe("AppointmentRepository (real SQL)", () => {
  let repo: AppointmentRepository;
  let db: ReturnType<typeof createTestDb>;

  beforeEach(() => {
    counter = 0;
    jest.clearAllMocks();
    db = createTestDb();
    mockHolder.db = db;
    initDatabase(db);
    db.execSync(`
      INSERT INTO clients VALUES ('c1', 'Ana', '111', NULL, NULL, 'x', 'x', 0, 1);
      INSERT INTO clients VALUES ('c2', 'Luis', '222', NULL, NULL, 'x', 'x', 0, 1);
      INSERT INTO services VALUES ('s1', 'Cut', 100, '#f00', 1, 'x', 'x');
      INSERT INTO services VALUES ('s2', 'Dye', 50, '#0f0', 1, 'x', 'x');
    `);
    repo = new AppointmentRepository();
  });

  const count = (table: string) =>
    db.getFirstSync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)!.n;

  describe("lists", () => {
    it("returns services with their prices; a custom price wins over the default", async () => {
      await repo.create(appt({ id: "x1" }), ["s1", { serviceId: "s2", price: 80 }]);

      const [found] = await repo.findBetweenDates(at(-60), at(60));

      expect(found.services.map((s) => [s.id, s.price]).sort()).toEqual([
        ["s1", 100],
        ["s2", 80],
      ]);
      expect(found.totalPrice).toBe(180);
    });

    it("findBetweenDates includes the start and excludes the end", async () => {
      const start = new Date(2026, 5, 10, 0, 0, 0);
      const end = new Date(2026, 5, 11, 0, 0, 0);
      await repo.create(appt({ id: "in-start", date: start.toISOString() }), ["s1"]);
      await repo.create(appt({ id: "last-minute", date: at(-1, end) }), ["s1"]);
      await repo.create(appt({ id: "at-end", date: end.toISOString() }), ["s1"]);

      const ids = (await repo.findBetweenDates(start.toISOString(), end.toISOString())).map((a) => a.id);

      expect(ids).toEqual(["in-start", "last-minute"]);
    });

    it("findUpcoming starts at midnight of the LOCAL day", async () => {
      const midnight = new Date();
      midnight.setHours(0, 0, 0, 0);
      await repo.create(appt({ id: "yesterday-late", date: at(-1, midnight) }), ["s1"]);
      await repo.create(appt({ id: "today-early", date: at(10, midnight) }), ["s1"]);

      const ids = (await repo.findUpcoming()).map((a) => a.id);

      expect(ids).toEqual(["today-early"]);
    });

    it("does not return deleted appointments", async () => {
      await repo.create(appt({ id: "gone", date: at(60) }), ["s1"]);
      await repo.softDelete("gone");

      expect(await repo.findUpcoming()).toEqual([]);
    });
  });

  describe("findUpcomingPending (next client)", () => {
    const now = new Date();

    it("skips finished, cancelled and deleted ones and returns the soonest", async () => {
      await repo.create(appt({ id: "finished", date: at(-90, now), durationMinutes: 30 }), ["s1"]);
      await repo.create(appt({ id: "cancelled", date: at(10, now), status: "cancelled" }), ["s1"]);
      await repo.create(appt({ id: "completed", date: at(15, now), status: "completed" }), ["s1"]);
      await repo.create(appt({ id: "later", date: at(120, now) }), ["s1"]);
      await repo.create(appt({ id: "sooner", date: at(30, now) }), ["s1"]);

      const [next] = await repo.findUpcomingPending(now, 1);

      expect(next.id).toBe("sooner");
    });

    it("counts an appointment that is in progress as still pending", async () => {
      await repo.create(appt({ id: "in-progress", date: at(-10, now), durationMinutes: 60 }), ["s1"]);
      await repo.create(appt({ id: "later", date: at(60, now) }), ["s1"]);

      const found = await repo.findUpcomingPending(now, 5);

      expect(found.map((a) => a.id)).toEqual(["in-progress", "later"]);
    });

    it("respects the limit", async () => {
      for (let i = 1; i <= 5; i++) {
        await repo.create(appt({ date: at(i * 30, now) }), ["s1"]);
      }

      expect(await repo.findUpcomingPending(now, 3)).toHaveLength(3);
    });

    it("returns nothing when there is nothing pending", async () => {
      expect(await repo.findUpcomingPending(now, 1)).toEqual([]);
    });
  });

  describe("createMany", () => {
    it("saves a whole series", async () => {
      await repo.createMany([
        { appointment: appt({ id: "s-1" }), services: ["s1"] },
        { appointment: appt({ id: "s-2" }), services: ["s1", "s2"] },
        { appointment: appt({ id: "s-3" }), services: ["s2"] },
      ]);

      expect(count("appointments")).toBe(3);
      expect(count("appointment_services")).toBe(4);
    });

    it("saves NOTHING if one date fails", async () => {
      await expect(
        repo.createMany([
          { appointment: appt({ id: "ok-1" }), services: ["s1"] },
          { appointment: appt({ id: "ok-2" }), services: ["s1"] },
          { appointment: appt({ id: "bad" }), services: ["no-such-service"] },
        ]),
      ).rejects.toThrow();

      expect(count("appointments")).toBe(0);
      expect(count("appointment_services")).toBe(0);
    });
  });

  describe("updatePaymentStatus", () => {
    const pivotRows = () =>
      db.getAllSync<any>("SELECT id, serviceId, customPrice FROM appointment_services ORDER BY serviceId");

    it("changes only the payment, leaving services and their prices alone", async () => {
      await repo.create(appt({ id: "p1" }), ["s1", { serviceId: "s2", price: 80 }]);
      const before = pivotRows();

      await repo.updatePaymentStatus("p1", "paid", "cash", undefined, false);

      expect(pivotRows()).toEqual(before); // same rows, same ids, prices NOT frozen
      const row = db.getFirstSync<any>("SELECT * FROM appointments WHERE id = 'p1'");
      expect(row.paymentStatus).toBe("paid");
      expect(row.paymentMethod).toBe("cash");
      expect(row.isFacturado).toBe(0);
    });

    it("keeps isFacturado when un-paying", async () => {
      await repo.create(appt({ id: "p2", isFacturado: false }), ["s1"]);
      await repo.updatePaymentStatus("p2", "paid", "cash", undefined, false);

      await repo.updatePaymentStatus("p2", "unpaid");

      const row = db.getFirstSync<any>("SELECT * FROM appointments WHERE id = 'p2'");
      expect(row.paymentStatus).toBe("unpaid");
      expect(row.paymentMethod).toBeNull();
      expect(row.isFacturado).toBe(0);
    });

    it("lets the default price changes reach an unpaid appointment", async () => {
      await repo.create(appt({ id: "p3", date: at(60) }), ["s1"]);
      await repo.updatePaymentStatus("p3", "paid", "cash", undefined, true);
      await repo.updatePaymentStatus("p3", "unpaid");

      db.execSync(`UPDATE services SET defaultPrice = 150 WHERE id = 's1'`);

      const [found] = await repo.findBetweenDates(at(0), at(120));
      expect(found.totalPrice).toBe(150);
    });
  });

  describe("decryption", () => {
    it("decrypts each client once, not once per appointment", async () => {
      for (let i = 0; i < 20; i++) {
        await repo.create(appt({ date: at(i * 5) }), ["s1"]);
      }

      const found = await repo.findBetweenDates(at(-10), at(200));

      expect(found).toHaveLength(20);
      // one name and one phone for the single client
      expect(encryptionService.decrypt).toHaveBeenCalledTimes(2);
    });
  });

  describe("indexes", () => {
    const plan = (sql: string, params: unknown[]) =>
      db
        .getAllSync<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, params as any[])
        .map((r) => r.detail)
        .join(" | ");

    it("a date range uses the date index", () => {
      expect(
        plan("SELECT * FROM appointments WHERE isDeleted = 0 AND date >= ? AND date < ?", ["a", "b"]),
      ).toContain("idx_appointments_date");
    });

    it("looking up the services of an appointment uses the pivot index", () => {
      expect(
        plan("SELECT * FROM appointment_services WHERE appointmentId = ?", ["x"]),
      ).toContain("idx_appointment_services_appointmentId");
    });

    it("a client's history uses the client index", () => {
      expect(
        plan("SELECT * FROM appointments WHERE isDeleted = 0 AND clientId = ?", ["c1"]),
      ).toContain("idx_appointments_clientId");
    });
  });
});
