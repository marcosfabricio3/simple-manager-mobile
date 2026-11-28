import { createTestDb, sqliteAvailable } from "@/src/testing/sqliteTestDb";
import { initDatabase } from "../initDatabase";

jest.mock("../database", () => ({ db: {} }));

const maybe = sqliteAvailable ? describe : describe.skip;

const columns = (db: ReturnType<typeof createTestDb>, table: string) =>
  db.getAllSync<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name);

const indexes = (db: ReturnType<typeof createTestDb>) =>
  db
    .getAllSync<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'`)
    .map((i) => i.name)
    .sort();

const version = (db: ReturnType<typeof createTestDb>) =>
  db.getFirstSync<{ user_version: number }>("PRAGMA user_version")!.user_version;

/** The schema of an early version of the app, before several columns existed. */
const OLD_SCHEMA = `
  CREATE TABLE clients (
    id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL,
    email TEXT, notes TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
    isDeleted INTEGER NOT NULL
  );
  CREATE TABLE appointments (
    id TEXT PRIMARY KEY NOT NULL, clientId TEXT NOT NULL, date TEXT NOT NULL,
    durationMinutes INTEGER NOT NULL, status TEXT NOT NULL, notes TEXT,
    createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, isDeleted INTEGER NOT NULL,
    FOREIGN KEY (clientId) REFERENCES clients(id)
  );
`;

maybe("initDatabase", () => {
  it("builds a complete database from nothing", () => {
    const db = createTestDb();

    initDatabase(db);

    expect(columns(db, "appointments")).toEqual(
      expect.arrayContaining(["paymentStatus", "seriesId", "recurrence", "paymentMethod", "paymentMethodDetails", "isFacturado"]),
    );
    expect(columns(db, "clients")).toContain("isNew");
    expect(indexes(db)).toEqual([
      "idx_appointment_services_appointmentId",
      "idx_appointments_clientId",
      "idx_appointments_date",
      "idx_appointments_seriesId",
    ]);
    expect(version(db)).toBe(2);
  });

  it("upgrades an old database and keeps its data", () => {
    const db = createTestDb();
    db.execSync(OLD_SCHEMA);
    db.execSync(`
      INSERT INTO clients VALUES ('c1', 'Ana', '111', NULL, NULL, '2025-01-01', '2025-01-01', 0);
      INSERT INTO appointments VALUES ('a1', 'c1', '2025-01-02T10:00:00.000Z', 60, 'completed', 'note', '2025-01-01', '2025-01-01', 0);
    `);

    initDatabase(db);

    const appt = db.getFirstSync<any>("SELECT * FROM appointments WHERE id = 'a1'");
    expect(appt.notes).toBe("note");
    expect(appt.seriesId).toBe("a1"); // old rows become their own series
    expect(appt.paymentStatus).toBe("unpaid");
    expect(appt.isFacturado).toBe(1);
    expect(version(db)).toBe(2);
  });

  it("marks a client as not new once they have a paid, finished appointment", () => {
    const db = createTestDb();
    db.execSync(OLD_SCHEMA);
    db.execSync(`
      INSERT INTO clients VALUES ('paid', 'Paid', '1', NULL, NULL, 'x', 'x', 0);
      INSERT INTO clients VALUES ('unpaid', 'Unpaid', '2', NULL, NULL, 'x', 'x', 0);
      INSERT INTO appointments VALUES ('a1', 'paid', '2024-01-02T10:00:00.000Z', 60, 'pending', NULL, 'x', 'x', 0);
      INSERT INTO appointments VALUES ('a2', 'unpaid', '2024-01-02T10:00:00.000Z', 60, 'pending', NULL, 'x', 'x', 0);
    `);
    // Payment status did not exist yet in the old schema: add it the way a user had it.
    db.execSync(`ALTER TABLE appointments ADD COLUMN paymentStatus TEXT NOT NULL DEFAULT 'unpaid'`);
    db.execSync(`UPDATE appointments SET paymentStatus = 'paid' WHERE id = 'a1'`);

    initDatabase(db);

    const isNew = (id: string) => db.getFirstSync<any>(`SELECT isNew FROM clients WHERE id = '${id}'`).isNew;
    expect(isNew("paid")).toBe(0);
    expect(isNew("unpaid")).toBe(1);
  });

  it("runs each migration only once", () => {
    const db = createTestDb();
    initDatabase(db);
    // A client that "became new again" must not be changed by a second start.
    db.execSync(`
      INSERT INTO clients VALUES ('c1', 'Ana', '1', NULL, NULL, 'x', 'x', 0, 1);
      INSERT INTO appointments VALUES ('a1', 'c1', '2024-01-02T10:00:00.000Z', 60, 'completed', 'unpaid', NULL, 'a1', 'none', NULL, NULL, 'x', 'x', 0, 1);
    `);
    db.execSync(`UPDATE appointments SET paymentStatus = 'paid' WHERE id = 'a1'`);

    initDatabase(db);

    expect(db.getFirstSync<any>("SELECT isNew FROM clients WHERE id = 'c1'").isNew).toBe(1);
    expect(version(db)).toBe(2);
  });

  it("rolls a failing migration back and reports the error", () => {
    const db = createTestDb();
    // A table with the same name as an index makes the indexes step fail.
    db.execSync(OLD_SCHEMA);
    db.execSync(`CREATE TABLE idx_appointments_date (x INTEGER)`);

    expect(() => initDatabase(db)).toThrow();
    // Step 1 finished and was saved; step 2 failed and did not advance the version.
    expect(version(db)).toBe(1);
  });
});
