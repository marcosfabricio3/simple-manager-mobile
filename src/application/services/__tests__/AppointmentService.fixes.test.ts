import { useSettingsStore } from "../../state/useSettingsStore";
import { AppointmentRepository } from "../../../infrastructure/repositories/AppointmentRepository";
import { ClientRepository } from "../../../infrastructure/repositories/ClientRepository";
import { ExpoNotificationService } from "../../../infrastructure/services/ExpoNotificationService";
import { AppointmentService } from "../AppointmentService";

jest.mock("../../../infrastructure/repositories/AppointmentRepository");
jest.mock("../../../infrastructure/repositories/ClientRepository");
jest.mock("../../../infrastructure/services/ExpoNotificationService");

const schedule = ExpoNotificationService.prototype
  .scheduleNotificationAsync as jest.Mock;
const cancel = ExpoNotificationService.prototype
  .cancelNotificationAsync as jest.Mock;

// Two days from now at 10:00 local time, so it is always in the future.
const startDate = () => {
  const d = new Date();
  d.setDate(d.getDate() + 2);
  d.setHours(10, 0, 0, 0);
  return d;
};

const storedAppointment = (overrides: object = {}) => ({
  id: "appt-1",
  clientId: "client-1",
  clientName: "Ana Pérez",
  date: startDate().toISOString(),
  durationMinutes: 60,
  status: "completed",
  paymentStatus: "paid",
  paymentMethod: "transfer",
  paymentMethodDetails: "CBU 123",
  seriesId: "series-1",
  recurrence: "none",
  isFacturado: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  isDeleted: false,
  services: [],
  totalPrice: 0,
  ...overrides,
});

describe("AppointmentService fixes", () => {
  let service: AppointmentService;

  beforeEach(() => {
    jest.clearAllMocks();
    useSettingsStore.setState({
      language: "es",
      notificationsEnabled: true,
      notificationAdvanceMin: 30,
    });
    jest
      .spyOn(AppointmentRepository.prototype, "findById")
      .mockResolvedValue(storedAppointment() as any);
    jest
      .spyOn(AppointmentRepository.prototype, "updateStatus")
      .mockResolvedValue(undefined);
    jest
      .spyOn(ClientRepository.prototype, "findById")
      .mockResolvedValue({ id: "client-1", name: "Ana Pérez", isNew: false } as any);
    service = new AppointmentService();
  });

  describe("update()", () => {
    it("keeps the payment method and details of the appointment", async () => {
      const repoUpdate = jest
        .spyOn(AppointmentRepository.prototype, "update")
        .mockResolvedValue(undefined);

      await service.update("appt-1", startDate().toISOString(), 45, ["svc-1"], "new note");

      const saved = repoUpdate.mock.calls[0][0];
      expect(saved.paymentMethod).toBe("transfer");
      expect(saved.paymentMethodDetails).toBe("CBU 123");
      expect(saved.durationMinutes).toBe(45);
    });
  });

  describe("updateStatus()", () => {
    it("cancels the reminder when the appointment is cancelled", async () => {
      await service.updateStatus("appt-1", "cancelled");

      expect(cancel).toHaveBeenCalledWith("appt-1");
      expect(schedule).not.toHaveBeenCalled();
    });

    it("brings the reminder back when the appointment is pending again", async () => {
      await service.updateStatus("appt-1", "pending");

      expect(schedule).toHaveBeenCalledTimes(1);
      expect(cancel).not.toHaveBeenCalled();
    });

    it("does not touch reminders when the appointment is completed", async () => {
      await service.updateStatus("appt-1", "completed");

      expect(schedule).not.toHaveBeenCalled();
      expect(cancel).not.toHaveBeenCalled();
    });
  });

  describe("reminder text", () => {
    const hhmm = (d: Date, locale: string) =>
      d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

    it("shows the time the appointment starts, not the time the alert fires", async () => {
      await service.updateStatus("appt-1", "pending");

      const [id, title, body, triggerDate] = schedule.mock.calls[0];
      const start = startDate();
      const fireTime = new Date(start.getTime() - 30 * 60_000);

      expect(id).toBe("appt-1");
      expect(title).toBe("Turno próximo");
      expect(body).toBe(`Tienes un turno con Ana Pérez a las ${hhmm(start, "es-ES")}`);
      expect(body).not.toContain(hhmm(fireTime, "es-ES"));
      expect(triggerDate.getTime()).toBe(fireTime.getTime());
    });

    it("uses the language chosen in settings", async () => {
      useSettingsStore.setState({ language: "en" });

      await service.updateStatus("appt-1", "pending");

      const [, title, body] = schedule.mock.calls[0];
      expect(title).toBe("Upcoming appointment");
      expect(body).toBe(
        `You have an appointment with Ana Pérez at ${hhmm(startDate(), "en-US")}`,
      );
    });
  });
});
