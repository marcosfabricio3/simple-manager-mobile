import * as SQLite from "expo-sqlite";

export const DB_NAME = "simple_manager.db";

function openDatabase() {
  const connection = SQLite.openDatabaseSync(DB_NAME);
  // This setting belongs to each connection, so it must be set on every open.
  connection.execSync("PRAGMA foreign_keys = ON;");
  return connection;
}

export let db = openDatabase();

/** Closes the connection so the database file can be replaced safely. */
export const closeDatabase = () => {
  try {
    db.closeSync();
  } catch {
    // Already closed.
  }
};

/** Closes and reopens the connection, picking up a replaced database file. */
export const reinitializeDatabase = () => {
  closeDatabase();
  db = openDatabase();
  return db;
};
