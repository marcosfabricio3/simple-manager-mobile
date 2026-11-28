import { db } from "@/src/infrastructure/database/database";
import { ExpoNotificationService } from "@/src/infrastructure/services/ExpoNotificationService";

export class DataResetService {
  /**
   * Deletes all user data but keeps the tables, so the app keeps working
   * right away. Children go first so foreign keys are never violated.
   * Scheduled reminders are cancelled too, since their appointments are gone.
   */
  async wipeAll(): Promise<void> {
    await db.withTransactionAsync(async () => {
      await db.execAsync(`
        DELETE FROM appointment_services;
        DELETE FROM appointments;
        DELETE FROM services;
        DELETE FROM clients;
        DELETE FROM records;
      `);
    });

    await new ExpoNotificationService().cancelAllNotificationsAsync();
  }
}
