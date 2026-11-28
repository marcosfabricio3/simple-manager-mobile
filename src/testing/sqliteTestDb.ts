/**
 * A real SQLite database for tests, with the small part of the expo-sqlite
 * API that the app uses. It runs the app's actual SQL (joins, JSON functions,
 * PRAGMAs, transactions), which a hand-written mock could never check.
 *
 * Uses node:sqlite (Node 22.5 or newer). On older Node it reports itself as
 * unavailable and the tests that need it are skipped.
 */
import type { SQLiteDatabase } from "expo-sqlite";

type Params = unknown[];

let DatabaseSync: (new (path: string) => any) | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  DatabaseSync = require("node:sqlite").DatabaseSync;
} catch {
  DatabaseSync = null;
}

export const sqliteAvailable = DatabaseSync !== null;

export function createTestDb() {
  const raw = new DatabaseSync!(":memory:");
  raw.exec("PRAGMA foreign_keys = ON;");

  // Rows come back with a null prototype; copy them so toEqual works.
  const all = (sql: string, params: Params = []) =>
    raw.prepare(sql).all(...params).map((row: object) => ({ ...row }));
  const first = (sql: string, params: Params = []) => all(sql, params)[0] ?? null;

  const inTransaction = <T>(work: () => T): T => {
    raw.exec("BEGIN");
    try {
      const result = work();
      raw.exec("COMMIT");
      return result;
    } catch (error) {
      raw.exec("ROLLBACK");
      throw error;
    }
  };

  const adapter = {
    execSync: (sql: string) => raw.exec(sql),
    execAsync: async (sql: string) => raw.exec(sql),
    runAsync: async (sql: string, params: Params = []) => {
      raw.prepare(sql).run(...params);
    },
    getAllSync: all,
    getFirstSync: first,
    getAllAsync: async (sql: string, params: Params = []) => all(sql, params),
    getFirstAsync: async (sql: string, params: Params = []) => first(sql, params),
    withTransactionSync: (work: () => void) => inTransaction(work),
    withTransactionAsync: async (work: () => Promise<void>) => {
      raw.exec("BEGIN");
      try {
        await work();
        raw.exec("COMMIT");
      } catch (error) {
        raw.exec("ROLLBACK");
        throw error;
      }
    },
    closeSync: () => raw.close(),
  };

  return adapter as unknown as SQLiteDatabase & { closeSync: () => void };
}
