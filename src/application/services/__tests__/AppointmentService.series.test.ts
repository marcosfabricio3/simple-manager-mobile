import { differenceInCalendarDays } from "date-fns";
import { AppointmentRepository } from "../../../infrastructure/repositories/AppointmentRepository";
import { ClientRepository } from "../../../infrastructure/repositories/ClientRepository";
import { ExpoNotificationService } from "../../../infrastructure/services/ExpoNotificationService";
import { useSettingsStore } from "../../state/useSettingsStore";
import {
  AppointmentService,
  MAX_PENDING_REMINDERS,
  SERIES_REMINDERS_AHEAD,
} from "../AppointmentService";

jest.mock("../../../infrastructure/repositories/AppointmentRepository");
jest.mock("../../../infrastructure/repositories/ClientRepository");
jest.mock("../../../infrastructure/services/ExpoNotificationService");
jest.mock("../../utils/id", () => {
  let next = 0;
  return { generateId: () => `id-${++next}` };
});

const schedule = ExpoNotificationService.prototype
  .scheduleNotificationAsync as jest.Mock;

const futureStart = () => {
  const d = new Date();
  d.setDate(d.getDate() + 3);
  d.setHours(10, 0, 0, 0);
  return d;
};

describe("AppointmentService: series, reminders and prices", () => {
  let service: AppointmentService;
  let create: jest.SpyInstance;
  let createMany: jest.SpyInstance;
  let clientFindById: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    useSettingsStore.setState({
      language: "es",
      notificationsEnabled: true,
      notificationAdvanceMin: 15,
    });
    create = jest.spyOn(AppointmentRepository.prototype, "create").mockResolvedValue(undefined);
    createMany = jest.spyOn(AppointmentRepository.prototype, "createMany").mockResolvedValue(undefined);
    clientFindById = jest
      .spyOn(ClientRepository.prototype, "findById")
      .mockResolvedValue({ id: "c1", name: "Ana", isNew: false } as any);
    service = new AppointmentService();
  });

  const createSeries = (recurrence: "weekly" | "biweekly" | "monthly" | "none") =>
    service.createWithExistingClient("c1", futureStart().toISOString(), 60, ["s1"], recurrence);

  describe("creating a series", () => {
    it.each([
      ["weekly", 52],
      ["biweekly", 26],
      ["monthly", 12],
    ] as const)("a %s series saves %i dates in ONE call", async (recurrence, total) => {
      await createSeries(recurrence);

      expect(createMany).toHaveBeenCalledTimes(1);
      expect(create).not.toHaveBeenCalled();
      const items = createMany.mock.calls[0][0];
      expect(items).toHaveLength(total);
      expect(new Set(items.map((i: any) => i.appointment.id)).size).toBe(total);
      expect(new Set(items.map((i: any) => i.appointment.seriesId)).size).toBe(1);
      expect(items.every((i: any) => i.services[0] === "s1")).toBe(true);
    });

    it("spaces weekly dates exactly 7 calendar days apart, even across a clock change", async () => {
      await createSeries("weekly");

      const dates = createMany.mock.calls[0][0].map((i: any) => new Date(i.appointment.date));
      for (let i = 1; i < dates.length; i++) {
        expect(differenceInCalendarDays(dates[i], dates[i - 1])).toBe(7);
        expect(dates[i].getHours()).toBe(10); // the wall-clock time never drifts
      }
    });

    it("a single appointment does not use the series path", async () => {
      await createSeries("none");

      expect(create).toHaveBeenCalledTimes(1);
      expect(createMany).not.toHaveBeenCalled();
    });

    it("schedules only the nearest reminders and looks the client up once", async () => {
      await createSeries("weekly");

      expect(schedule).toHaveBeenCalledTimes(SERIES_REMINDERS_AHEAD);
      expect(clientFindById).toHaveBeenCalledTimes(1);
    });

    it("schedules nothing and keeps nothing if saving the series fails", async () => {
      createMany.mockRejectedValueOnce(new Error("disk full"));

      await expect(createSeries("weekly")).rejects.toThrow("disk full");

      expect(schedule).not.toHaveBeenCalled();
    });

    it("does not schedule reminders when notifications are off", async () => {
      useSettingsStore.setState({ notificationsEnabled: false });

      await createSeries("weekly");

      expect(schedule).not.toHaveBeenCalled();
    });
  });

  describe("refreshReminders", () => {
    const pending = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `p${i}`,
        clientName: `Client ${i}`,
        date: new Date(futureStart().getTime() + i * 3_600_000).toISOString(),
      }));

    it("schedules the next pending appointments, up to the limit", async () => {
      const find = jest
        .spyOn(AppointmentRepository.prototype, "findUpcomingPending")
        .mockResolvedValue(pending(12) as any);

      await service.refreshReminders();

      expect(find).toHaveBeenCalledWith(expect.any(Date), MAX_PENDING_REMINDERS);
      expect(schedule).toHaveBeenCalledTimes(12);
      expect(schedule.mock.calls[0][0]).toBe("p0");
      expect(schedule.mock.calls[0][2]).toContain("Client 0");
    });

    it("does nothing when notifications are off", async () => {
      useSettingsStore.setState({ notificationsEnabled: false });
      const find = jest.spyOn(AppointmentRepository.prototype, "findUpcomingPending");

      await service.refreshReminders();

      expect(find).not.toHaveBeenCalled();
      expect(schedule).not.toHaveBeenCalled();
    });
  });

  describe("getNextAppointment", () => {
    it("returns the first pending appointment", async () => {
      jest
        .spyOn(AppointmentRepository.prototype, "findUpcomingPending")
        .mockResolvedValue([{ id: "n1" }, { id: "n2" }] as any);

      expect((await service.getNextAppointment())?.id).toBe("n1");
    });

    it("returns null when there is none", async () => {
      jest.spyOn(AppointmentRepository.prototype, "findUpcomingPending").mockResolvedValue([]);

      expect(await service.getNextAppointment()).toBeNull();
    });
  });

  describe("price validation", () => {
    const withPrice = (price: number | null) =>
      service.createWithExistingClient("c1", futureStart().toISOString(), 60, [
        { serviceId: "s1", price },
      ]);

    it.each([[-5], [NaN], [Infinity]])("rejects %p and saves nothing", async (price) => {
      await expect(withPrice(price)).rejects.toThrow("El precio debe ser un número");

      expect(create).not.toHaveBeenCalled();
    });

    it.each([[0], [12.5], [null]])("accepts %p", async (price) => {
      await withPrice(price);

      expect(create).toHaveBeenCalledTimes(1);
    });

    it("rejects a bad price when editing too", async () => {
      jest.spyOn(AppointmentRepository.prototype, "findById").mockResolvedValue({ id: "a1" } as any);

      await expect(
        service.update("a1", futureStart().toISOString(), 60, [{ serviceId: "s1", price: -1 }]),
      ).rejects.toThrow("El precio debe ser un número");
    });
  });

  describe("updatePaymentStatus", () => {
    it("never rewrites the appointment or its services", async () => {
      const repoUpdate = jest.spyOn(AppointmentRepository.prototype, "update");
      const pay = jest
        .spyOn(AppointmentRepository.prototype, "updatePaymentStatus")
        .mockResolvedValue(undefined);
      jest.spyOn(AppointmentRepository.prototype, "findById").mockResolvedValue(null);

      await service.updatePaymentStatus("a1", "paid", "cash", undefined, false);

      expect(pay).toHaveBeenCalledWith("a1", "paid", "cash", undefined, false);
      expect(repoUpdate).not.toHaveBeenCalled();
    });
  });
});
