/**
 * End-to-end flows with the REAL stack below the screens: services,
 * repositories, SQL (a real SQLite database), migrations and encryption.
 * Only the phone's own APIs (secure store, random bytes, notifications) are faked.
 */
import CryptoJS from "crypto-js";
import { AppointmentService } from "@/src/application/services/AppointmentService";
import { ClientService } from "@/src/application/services/ClientService";
import { DataResetService } from "@/src/application/services/DataResetService";
import { EncryptionService } from "@/src/application/services/EncryptionService";
import { ServiceService } from "@/src/application/services/ServiceService";
import { useSettingsStore } from "@/src/application/state/useSettingsStore";
import { localDateKey } from "@/src/application/utils/dateKey";
import { initDatabase } from "@/src/infrastructure/database/initDatabase";
import { ExpoNotificationService } from "@/src/infrastructure/services/ExpoNotificationService";
import { createTestDb, sqliteAvailable } from "@/src/testing/sqliteTestDb";

const mockHolder: { db: any } = { db: null };
const mockStore: Record<string, string> = {};

jest.mock("@/src/infrastructure/database/database", () => ({
  get db() {
    return mockHolder.db;
  },
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async (key: string) => mockStore[key] ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockStore[key] = value;
  }),
}));
jest.mock("expo-crypto", () => {
  let n = 0;
  return {
    randomUUID: () => `uuid-${++n}`,
    getRandomBytesAsync: async (size: number) =>
      new Uint8Array(require("crypto").randomBytes(size)),
  };
});
jest.mock("@/src/infrastructure/services/ExpoNotificationService");

const schedule = ExpoNotificationService.prototype.scheduleNotificationAsync as jest.Mock;
const cancel = ExpoNotificationService.prototype.cancelNotificationAsync as jest.Mock;
const cancelAll = ExpoNotificationService.prototype.cancelAllNotificationsAsync as jest.Mock;

const maybe = sqliteAvailable ? describe : describe.skip;

const inDays = (days: number, hour = 10, minute = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  return d;
};

maybe("app flows (real services + real SQL)", () => {
  let db: ReturnType<typeof createTestDb>;
  let appts: AppointmentService;
  let clients: ClientService;
  let services: ServiceService;

  const row = <T = any>(sql: string, params: unknown[] = []) =>
    db.getFirstSync<T>(sql, params as any[]);
  const count = (table: string, where = "1=1") =>
    row<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)!.n;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockStore).forEach((k) => delete mockStore[k]);
    EncryptionService.clearKeyCache();
    useSettingsStore.setState({
      language: "es",
      notificationsEnabled: true,
      notificationAdvanceMin: 15,
    });
    db = createTestDb();
    mockHolder.db = db;
    initDatabase(db);
    appts = new AppointmentService();
    clients = new ClientService();
    services = new ServiceService();
  });

  const newService = (name = "Corte", price = 100) => services.create(name, price, "#ff0000");

  describe("first use", () => {
    it("starts with the full schema and every migration applied", () => {
      expect(row<any>("PRAGMA user_version").user_version).toBe(2);
      const tables = db
        .getAllSync<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'")
        .map((t) => t.name);
      expect(tables).toEqual(
        expect.arrayContaining(["clients", "services", "appointments", "appointment_services", "records"]),
      );
    });

    it("stores client data encrypted and reads it back readable", async () => {
      await clients.create({
        id: "c1",
        name: "José Muñoz",
        phone: "+54 11 5555-1234",
        notes: "Alérgico al látex",
        createdAt: "x",
        updatedAt: "x",
        isDeleted: false,
        isNew: true,
      });

      const stored = row<any>("SELECT * FROM clients WHERE id = 'c1'");
      for (const field of ["name", "phone", "notes"]) {
        expect(stored[field]).toMatch(/^enc_v3:/);
      }
      expect(JSON.stringify(stored)).not.toContain("Muñoz");
      expect(JSON.stringify(stored)).not.toContain("látex");

      const [client] = await clients.listAll();
      expect(client).toMatchObject({ name: "José Muñoz", phone: "+54 11 5555-1234", notes: "Alérgico al látex" });
    });
  });

  describe("creating appointments", () => {
    it("creates a client and an appointment, with the right total and reminder", async () => {
      const cut = await newService("Corte", 100);
      const dye = await newService("Tinte", 50);
      const start = inDays(2, 10);

      await appts.createWithClient("Ana Pérez", "111", start.toISOString(), 60, [
        cut.id,
        { serviceId: dye.id, price: 80 },
      ]);

      const [found] = await appts.listBetweenDates(inDays(2, 0).toISOString(), inDays(3, 0).toISOString());
      expect(found.clientName).toBe("Ana Pérez");
      expect(found.totalPrice).toBe(180); // 100 + custom 80
      expect(found.status).toBe("pending");
      expect(schedule).toHaveBeenCalledTimes(1);
      expect(schedule.mock.calls[0][2]).toContain("Ana Pérez");
    });

    it("saves a weekly series completely, with only the nearest reminders", async () => {
      const cut = await newService();
      await clients.create({ id: "c1", name: "Ana", phone: "1", createdAt: "x", updatedAt: "x", isDeleted: false, isNew: true });

      await appts.createWithExistingClient("c1", inDays(1, 9).toISOString(), 30, [cut.id], "weekly");

      expect(count("appointments")).toBe(52);
      expect(count("appointment_services")).toBe(52);
      expect(row<any>("SELECT COUNT(DISTINCT seriesId) AS n FROM appointments").n).toBe(1);
      expect(schedule).toHaveBeenCalledTimes(10);

      schedule.mockClear();
      await appts.refreshReminders();
      expect(schedule).toHaveBeenCalledTimes(40);
    });

    it("rejects a bad price without saving anything", async () => {
      const cut = await newService();
      await expect(
        appts.createWithClient("Ana", "1", inDays(1).toISOString(), 60, [{ serviceId: cut.id, price: -3 }]),
      ).rejects.toThrow("El precio debe ser un número");

      expect(count("appointments")).toBe(0);
      expect(count("clients")).toBe(0);
    });
  });

  describe("editing and paying", () => {
    const setup = async () => {
      const cut = await newService("Corte", 100);
      await appts.createWithClient("Ana", "1", inDays(2).toISOString(), 60, [cut.id]);
      const { id } = row<any>("SELECT id FROM appointments");
      return { id, cut };
    };

    it("editing an appointment keeps how it was paid", async () => {
      const { id, cut } = await setup();
      await appts.updatePaymentStatus(id, "paid", "transfer", "CBU 123", true);

      await appts.update(id, inDays(3, 16).toISOString(), 90, [cut.id], "nueva nota");

      const saved = row<any>("SELECT * FROM appointments WHERE id = ?", [id]);
      expect(saved.paymentStatus).toBe("paid");
      expect(saved.paymentMethod).toBe("transfer");
      expect(saved.paymentMethodDetails).toBe("CBU 123");
      expect(saved.durationMinutes).toBe(90);
      expect(saved.notes).toBe("nueva nota");
    });

    it("paying and un-paying keeps isFacturado and never freezes prices", async () => {
      const { id } = await setup();

      await appts.updatePaymentStatus(id, "paid", "cash", undefined, false);
      await appts.updatePaymentStatus(id, "unpaid");
      db.execSync("UPDATE services SET defaultPrice = 250");

      const saved = row<any>("SELECT * FROM appointments WHERE id = ?", [id]);
      expect(saved.isFacturado).toBe(0);
      expect(saved.paymentMethod).toBeNull();
      const [found] = await appts.listBetweenDates(inDays(0, 0).toISOString(), inDays(10, 0).toISOString());
      expect(found.totalPrice).toBe(250);
    });

    it("a client stops being new after a paid, completed appointment", async () => {
      const { id } = await setup();
      expect(row<any>("SELECT isNew FROM clients").isNew).toBe(1);

      await appts.updateStatus(id, "completed");
      await appts.updatePaymentStatus(id, "paid", "cash", undefined, true);

      expect(row<any>("SELECT isNew FROM clients").isNew).toBe(0);
    });

    it("cancelling cancels the reminder, and reviving it schedules again", async () => {
      const { id } = await setup();
      schedule.mockClear();

      await appts.updateStatus(id, "cancelled");
      expect(cancel).toHaveBeenCalledWith(id);

      await appts.updateStatus(id, "pending");
      expect(schedule).toHaveBeenCalledTimes(1);
    });

    it("finds the next client, skipping cancelled and finished ones", async () => {
      const cut = await newService();
      await clients.create({ id: "c1", name: "Ana", phone: "1", createdAt: "x", updatedAt: "x", isDeleted: false, isNew: true });
      await appts.createWithExistingClient("c1", inDays(0, 0, 5).toISOString(), 5, [cut.id]); // already over today
      await appts.createWithExistingClient("c1", inDays(1, 9).toISOString(), 30, [cut.id]);
      await appts.createWithExistingClient("c1", inDays(3, 9).toISOString(), 30, [cut.id]);
      const dayOne = row<any>("SELECT id FROM appointments WHERE date = ?", [inDays(1, 9).toISOString()]);
      await appts.updateStatus(dayOne.id, "cancelled");

      const next = await appts.getNextAppointment();

      expect(next?.date).toBe(inDays(3, 9).toISOString());
    });
  });

  describe("days and time zones", () => {
    it("an evening appointment belongs to the day it was booked for", async () => {
      const cut = await newService();
      await clients.create({ id: "c1", name: "Ana", phone: "1", createdAt: "x", updatedAt: "x", isDeleted: false, isNew: true });
      const evening = inDays(4, 22, 30);
      await appts.createWithExistingClient("c1", evening.toISOString(), 60, [cut.id]);

      const dayStart = inDays(4, 0);
      const dayEnd = inDays(5, 0);
      const inThatDay = await appts.listBetweenDates(dayStart.toISOString(), dayEnd.toISOString());
      const inNextDay = await appts.listBetweenDates(dayEnd.toISOString(), inDays(6, 0).toISOString());

      expect(inThatDay).toHaveLength(1);
      expect(inNextDay).toHaveLength(0);
      expect(localDateKey(inThatDay[0].date)).toBe(localDateKey(dayStart));
    });

    it("a week that crosses two months returns every appointment", async () => {
      const cut = await newService();
      await clients.create({ id: "c1", name: "Ana", phone: "1", createdAt: "x", updatedAt: "x", isDeleted: false, isNew: true });
      const lastOfMonth = new Date(2027, 0, 31, 10, 0);
      const firstOfNext = new Date(2027, 1, 1, 10, 0);
      await appts.createWithExistingClient("c1", lastOfMonth.toISOString(), 30, [cut.id]);
      await appts.createWithExistingClient("c1", firstOfNext.toISOString(), 30, [cut.id]);

      const week = await appts.listBetweenDates(
        new Date(2027, 0, 25).toISOString(),
        new Date(2027, 1, 2).toISOString(),
      );

      expect(week).toHaveLength(2);
    });

    it("weekly dates keep the same wall-clock time across the year", async () => {
      const cut = await newService();
      await clients.create({ id: "c1", name: "Ana", phone: "1", createdAt: "x", updatedAt: "x", isDeleted: false, isNew: true });

      await appts.createWithExistingClient("c1", inDays(1, 10).toISOString(), 30, [cut.id], "weekly");

      const hours = db
        .getAllSync<{ date: string }>("SELECT date FROM appointments")
        .map((r) => new Date(r.date).getHours());
      expect(new Set(hours)).toEqual(new Set([10]));
    });
  });

  describe("wiping everything", () => {
    it("empties the tables, cancels reminders, and the app keeps working", async () => {
      const cut = await newService();
      await appts.createWithClient("Ana", "1", inDays(2).toISOString(), 60, [cut.id]);

      await new DataResetService().wipeAll();

      expect(cancelAll).toHaveBeenCalledTimes(1);
      for (const table of ["appointments", "appointment_services", "clients", "services", "records"]) {
        expect(count(table)).toBe(0);
      }

      // The old bug: tables were dropped, so everything after a wipe failed.
      const again = await newService("Nuevo", 10);
      await appts.createWithClient("Luis", "2", inDays(2).toISOString(), 30, [again.id]);
      expect(count("appointments")).toBe(1);
    });
  });

  describe("data written by older versions", () => {
    it("reads clients encrypted with the previous formats (enc_v2, enc_v1)", async () => {
      const key = CryptoJS.lib.WordArray.random(32).toString(CryptoJS.enc.Base64);
      mockStore["v2.aes256gcm.master.key"] = key;
      const iv = CryptoJS.lib.WordArray.random(16);
      const v2 = (text: string) =>
        `enc_v2:${iv.toString(CryptoJS.enc.Base64)}.${CryptoJS.AES.encrypt(text, CryptoJS.enc.Base64.parse(key), {
          iv,
          mode: CryptoJS.mode.CBC,
          padding: CryptoJS.pad.Pkcs7,
        }).toString()}`;
      const v1 = (text: string) => `enc_v1:${Buffer.from(text, "utf8").toString("base64")}`;

      db.execSync(`
        INSERT INTO clients VALUES ('old2', '${v2("María López")}', '${v2("222")}', NULL, '${v2("nota v2")}', 'x', 'x', 0, 0);
        INSERT INTO clients VALUES ('old1', '${v1("Pedro Ruiz")}', '${v1("333")}', NULL, NULL, 'x', 'x', 0, 0);
        INSERT INTO clients VALUES ('plain', 'Sin cifrar', '444', NULL, NULL, 'x', 'x', 0, 0);
      `);

      const all = await clients.listAll();
      const byName = Object.fromEntries(all.map((c) => [c.id, c]));

      expect(byName.old2).toMatchObject({ name: "María López", phone: "222", notes: "nota v2" });
      expect(byName.old1).toMatchObject({ name: "Pedro Ruiz", phone: "333" });
      expect(byName.plain).toMatchObject({ name: "Sin cifrar", phone: "444" });
    });

    it("upgrades a database from an early version and keeps everything usable", async () => {
      const old = createTestDb();
      old.execSync(`
        CREATE TABLE clients (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT, notes TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, isDeleted INTEGER NOT NULL);
        CREATE TABLE services (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, defaultPrice REAL NOT NULL, color TEXT NOT NULL, isActive INTEGER NOT NULL, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL);
        CREATE TABLE appointments (id TEXT PRIMARY KEY NOT NULL, clientId TEXT NOT NULL, date TEXT NOT NULL, durationMinutes INTEGER NOT NULL, status TEXT NOT NULL, notes TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, isDeleted INTEGER NOT NULL);
        CREATE TABLE appointment_services (id TEXT PRIMARY KEY NOT NULL, appointmentId TEXT NOT NULL, serviceId TEXT NOT NULL, customPrice REAL, createdAt TEXT NOT NULL);
        INSERT INTO clients VALUES ('c1', 'Vieja', '1', NULL, NULL, 'x', 'x', 0);
        INSERT INTO services VALUES ('s1', 'Corte', 100, '#000', 1, 'x', 'x');
        INSERT INTO appointments VALUES ('a1', 'c1', '${inDays(2, 10).toISOString()}', 60, 'pending', 'hola', 'x', 'x', 0);
        INSERT INTO appointment_services VALUES ('p1', 'a1', 's1', NULL, 'x');
      `);
      mockHolder.db = old;
      initDatabase(old);

      const [found] = await new AppointmentService().listBetweenDates(inDays(2, 0).toISOString(), inDays(3, 0).toISOString());

      expect(found).toMatchObject({ id: "a1", notes: "hola", totalPrice: 100, paymentStatus: "unpaid", isFacturado: true, seriesId: "a1" });
      await new AppointmentService().updatePaymentStatus("a1", "paid", "cash", undefined, true);
      expect(old.getFirstSync<any>("SELECT paymentStatus FROM appointments").paymentStatus).toBe("paid");
    });
  });
});
