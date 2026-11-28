import { db } from "@/src/infrastructure/database/database";
import { ExpoNotificationService } from "@/src/infrastructure/services/ExpoNotificationService";
import { DataResetService } from "../DataResetService";

jest.mock("@/src/infrastructure/database/database", () => ({
  db: {
    withTransactionAsync: jest.fn(async (task: () => Promise<void>) => task()),
    execAsync: jest.fn(async () => undefined),
  },
}));
jest.mock("@/src/infrastructure/services/ExpoNotificationService");

describe("DataResetService", () => {
  beforeEach(() => jest.clearAllMocks());

  it("empties the tables without dropping them", async () => {
    await new DataResetService().wipeAll();

    const sql = (db.execAsync as jest.Mock).mock.calls[0][0] as string;
    expect(sql).not.toMatch(/DROP/i);
    for (const table of ["appointment_services", "appointments", "services", "clients", "records"]) {
      expect(sql).toContain(`DELETE FROM ${table};`);
    }
  });

  it("deletes child rows before parent rows", async () => {
    await new DataResetService().wipeAll();

    const sql = (db.execAsync as jest.Mock).mock.calls[0][0] as string;
    expect(sql.indexOf("appointment_services")).toBeLessThan(sql.indexOf("appointments;"));
    expect(sql.indexOf("appointments;")).toBeLessThan(sql.indexOf("clients;"));
  });

  it("runs inside a transaction and cancels every scheduled reminder", async () => {
    await new DataResetService().wipeAll();

    expect(db.withTransactionAsync).toHaveBeenCalledTimes(1);
    expect(
      ExpoNotificationService.prototype.cancelAllNotificationsAsync,
    ).toHaveBeenCalledTimes(1);
  });
});
