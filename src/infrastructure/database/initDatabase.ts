import type { SQLiteDatabase } from "expo-sqlite";
import { db } from "./database";

/** The full, current schema. Safe to run on every start (IF NOT EXISTS). */
const CREATE_TABLES = `
  CREATE TABLE IF NOT EXISTS records (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT,
      metadata TEXT,
      type TEXT NOT NULL,
      userId TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      isDeleted INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS clients (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT, -- no longer used; kept so existing databases and old backups still match
      notes TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      isDeleted INTEGER NOT NULL,
      isNew INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS services (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      defaultPrice REAL NOT NULL,
      color TEXT NOT NULL,
      isActive INTEGER NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY NOT NULL,
      clientId TEXT NOT NULL,
      date TEXT NOT NULL,
      durationMinutes INTEGER NOT NULL,
      status TEXT NOT NULL,
      paymentStatus TEXT NOT NULL DEFAULT 'unpaid',
      notes TEXT,
      seriesId TEXT NOT NULL,
      recurrence TEXT NOT NULL DEFAULT 'none',
      paymentMethod TEXT,
      paymentMethodDetails TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      isDeleted INTEGER NOT NULL,
      isFacturado INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (clientId) REFERENCES clients(id)
  );

  CREATE TABLE IF NOT EXISTS appointment_services (
      id TEXT PRIMARY KEY NOT NULL,
      appointmentId TEXT NOT NULL,
      serviceId TEXT NOT NULL,
      customPrice REAL,
      createdAt TEXT NOT NULL,
      FOREIGN KEY (appointmentId) REFERENCES appointments(id),
      FOREIGN KEY (serviceId) REFERENCES services(id)
  );
`;

/** Adds a column only when it is missing. Returns true if it was added. */
function addColumnIfMissing(
  database: SQLiteDatabase,
  table: string,
  column: string,
  definition: string,
): boolean {
  const columns = database.getAllSync<{ name: string }>(`PRAGMA table_info(${table})`);
  if (columns.some((c) => c.name === column)) return false;

  database.execSync(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  return true;
}

/**
 * Each step runs ONCE, in order, inside a transaction, and the database
 * remembers how many ran (PRAGMA user_version). Never edit or reorder a step
 * that has shipped: add a new one at the end.
 */
const MIGRATIONS: ((database: SQLiteDatabase) => void)[] = [
  // 1. Columns that older versions of the app did not have.
  (database) => {
    addColumnIfMissing(database, "appointments", "paymentStatus", "TEXT NOT NULL DEFAULT 'unpaid'");
    if (addColumnIfMissing(database, "appointments", "seriesId", "TEXT")) {
      database.execSync(`UPDATE appointments SET seriesId = id WHERE seriesId IS NULL;`);
    }
    addColumnIfMissing(database, "appointments", "recurrence", "TEXT NOT NULL DEFAULT 'none'");
    addColumnIfMissing(database, "clients", "isNew", "INTEGER NOT NULL DEFAULT 1");
    addColumnIfMissing(database, "appointments", "paymentMethod", "TEXT");
    addColumnIfMissing(database, "appointments", "paymentMethodDetails", "TEXT");
    addColumnIfMissing(database, "appointments", "isFacturado", "INTEGER NOT NULL DEFAULT 1");

    // Clients with a paid, finished appointment are not "new" any more.
    // datetime() on both sides: dates are ISO text with a "T", which would not
    // compare correctly against datetime('now') as plain text.
    database.execSync(`
      UPDATE clients
      SET isNew = 0
      WHERE id IN (
        SELECT clientId
        FROM appointments
        WHERE status != 'cancelled'
          AND paymentStatus = 'paid'
          AND (status = 'completed' OR datetime(date) < datetime('now'))
      );
    `);
  },

  // 2. Indexes. Without them every list scans the whole table, and the
  //    services of each appointment are searched by reading the whole pivot table.
  (database) => {
    database.execSync(`
      CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(date);
      CREATE INDEX IF NOT EXISTS idx_appointments_clientId ON appointments(clientId);
      CREATE INDEX IF NOT EXISTS idx_appointments_seriesId ON appointments(seriesId);
      CREATE INDEX IF NOT EXISTS idx_appointment_services_appointmentId ON appointment_services(appointmentId);
    `);
  },
];

/**
 * Creates missing tables and runs the migrations that have not run yet.
 * If a step fails it is rolled back and the error is thrown: a half-migrated
 * database must not be used silently.
 */
export function initDatabase(database: SQLiteDatabase = db) {
  database.execSync(CREATE_TABLES);

  const row = database.getFirstSync<{ user_version: number }>("PRAGMA user_version");
  for (let version = row?.user_version ?? 0; version < MIGRATIONS.length; version++) {
    database.withTransactionSync(() => {
      MIGRATIONS[version](database);
      database.execSync(`PRAGMA user_version = ${version + 1}`);
    });
  }
}
