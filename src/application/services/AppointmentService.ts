import { useSettingsStore } from "@/src/application/state/useSettingsStore";
import {
  Appointment, RecurrenceType
} from "../../domain/entities/Appointment";
import { addWeeks, addMonths } from "date-fns";
import { Client } from "../../domain/entities/Client";
import { AppointmentRepository } from "../../infrastructure/repositories/AppointmentRepository";
import { ClientRepository } from "../../infrastructure/repositories/ClientRepository";
import { ExpoNotificationService } from "../../infrastructure/services/ExpoNotificationService";
import { translations } from "@/src/presentation/translations/translations";
import { generateId } from "../utils/id";

export type SelectedService = string | { serviceId: string; price: number | null };

/** Reminders scheduled when a series is created. */
export const SERIES_REMINDERS_AHEAD = 10;
/** Reminders kept scheduled for the next pending appointments overall. */
export const MAX_PENDING_REMINDERS = 40;

export class AppointmentService {
  private appointmentRepo = new AppointmentRepository();
  private clientRepo = new ClientRepository();
  private notificationService = new ExpoNotificationService();

  private async scheduleReminder(appointment: Appointment, clientName: string) {
    const { notificationsEnabled, notificationAdvanceMin, language } =
      useSettingsStore.getState();

    if (!notificationsEnabled) {
      return; // Do not schedule if user disabled notifications globally
    }

    const startDate = new Date(appointment.date);
    const triggerDate = new Date(
      startDate.getTime() - notificationAdvanceMin * 60_000,
    );

    // The text shows when the appointment starts, not when the alert fires.
    const tr = translations[language].appointments;
    const time = startDate.toLocaleTimeString(
      language === "es" ? "es-ES" : "en-US",
      { hour: "2-digit", minute: "2-digit" },
    );
    const body = tr.reminderBody
      .replace("{client}", () => clientName)
      .replace("{time}", () => time);

    await this.notificationService.scheduleNotificationAsync(
      appointment.id,
      tr.reminderTitle,
      body,
      triggerDate,
    );
  }

  /** The repeats of a series (not the first one), for about a year ahead. */
  private buildRecurrence(
    base: Appointment,
    recurrence: RecurrenceType,
  ): Appointment[] {
    if (recurrence === "none") return [];

    const startDate = new Date(base.date);
    let maxCount = 0;
    if (recurrence === "weekly") maxCount = 52;
    else if (recurrence === "biweekly") maxCount = 26;
    else if (recurrence === "monthly") maxCount = 12;

    const now = new Date().toISOString();
    const instances: Appointment[] = [];
    for (let i = 1; i < maxCount; i++) {
      let nextDate: Date;
      if (recurrence === "weekly") nextDate = addWeeks(startDate, i);
      else if (recurrence === "biweekly") nextDate = addWeeks(startDate, i * 2);
      else nextDate = addMonths(startDate, i);

      instances.push({
        ...base,
        id: generateId(),
        date: nextDate.toISOString(),
        createdAt: now,
        updatedAt: now,
      });
    }
    return instances;
  }

  /**
   * Saves the appointment and, for a series, all its repeats in ONE transaction,
   * so a failure never leaves half a series. Returns everything that was saved.
   */
  private async saveWithRecurrence(
    appointment: Appointment,
    serviceIds: SelectedService[],
    recurrence: RecurrenceType,
  ): Promise<Appointment[]> {
    const instances = this.buildRecurrence(appointment, recurrence);
    if (instances.length === 0) {
      await this.appointmentRepo.create(appointment, serviceIds);
      return [appointment];
    }

    const all = [appointment, ...instances];
    await this.appointmentRepo.createMany(
      all.map((a) => ({ appointment: a, services: serviceIds })),
    );
    return all;
  }

  /**
   * Reminders only for the nearest dates. Phones limit how many alarms an app
   * can hold (iOS keeps 64), so the rest are brought back by refreshReminders().
   */
  private async scheduleNearestReminders(
    appointments: Appointment[],
    clientName: string,
  ) {
    for (const appointment of appointments.slice(0, SERIES_REMINDERS_AHEAD)) {
      await this.scheduleReminder(appointment, clientName);
    }
  }

  /**
   * Call when the app starts: schedules the reminders of the next pending
   * appointments, including series dates that were left out when created.
   * Scheduling the same appointment again just replaces its reminder.
   */
  async refreshReminders(limit: number = MAX_PENDING_REMINDERS) {
    if (!useSettingsStore.getState().notificationsEnabled) return;

    const upcoming = await this.appointmentRepo.findUpcomingPending(new Date(), limit);
    for (const appointment of upcoming) {
      await this.scheduleReminder(appointment, appointment.clientName);
    }
  }

  /** A price must be empty (use the service price) or a number that is not negative. */
  private assertValidPrices(services: SelectedService[]) {
    for (const svc of services) {
      if (typeof svc === "string" || svc.price === null) continue;
      if (!Number.isFinite(svc.price) || svc.price < 0) {
        const { language } = useSettingsStore.getState();
        throw new Error(translations[language].services.priceInvalid);
      }
    }
  }

  /**
   * Creates an appointment. Creates the client on the fly if it doesn't exist.
   */
  async createWithClient(
    clientName: string,
    clientPhone: string,
    dateIsoString: string,
    durationMinutes: number,
    serviceIds: SelectedService[],
    recurrence: RecurrenceType = "none",
    notes?: string,
  ) {
    if (!clientName.trim()) throw new Error("Nombre del cliente es requerido.");
    if (!dateIsoString) throw new Error("Fecha del turno es requerida.");
    if (serviceIds.length === 0)
      throw new Error("Debes seleccionar al menos un servicio.");
    this.assertValidPrices(serviceIds);

    const now = new Date().toISOString();

    // 1. Handle Client Creation
    const client: Client = {
      id: generateId(),
      name: clientName.trim(),
      phone: clientPhone.trim(),
      createdAt: now,
      updatedAt: now,
      isDeleted: false,
      isNew: true,
    };

    await this.clientRepo.create(client);

    const seriesId = generateId();

    // 2. Handle Appointment
    const appointment: Appointment = {
      id: generateId(),
      clientId: client.id,
      date: dateIsoString,
      durationMinutes,
      status: "pending",
      paymentStatus: "unpaid",
      notes: notes?.trim() || "",
      seriesId,
      recurrence,
      isFacturado: true, // Default to true, will be updated if needed
      createdAt: now,
      updatedAt: now,
      isDeleted: false,
    };

    // 3. Persist atomically (the whole series, if it repeats). The client was
    //    saved first, so if this fails remove it: no client without appointments.
    let created: Appointment[];
    try {
      created = await this.saveWithRecurrence(appointment, serviceIds, recurrence);
    } catch (error) {
      await this.clientRepo.softDelete(client.id);
      throw error;
    }

    // 4. Schedule Notifications
    await this.scheduleNearestReminders(created, client.name);
  }

  /**
   * Creates an appointment linking it to an already existing client.
   */
  async createWithExistingClient(
    clientId: string,
    dateIsoString: string,
    durationMinutes: number,
    serviceIds: SelectedService[],
    recurrence: RecurrenceType = "none",
    notes?: string,
  ) {
    if (!clientId) throw new Error("Debes seleccionar un cliente válido.");
    if (!dateIsoString) throw new Error("Fecha del turno es requerida.");
    if (serviceIds.length === 0)
      throw new Error("Debes seleccionar al menos un servicio.");
    this.assertValidPrices(serviceIds);

    const now = new Date().toISOString();

    const seriesId = generateId();

    const appointment: Appointment = {
      id: generateId(),
      clientId: clientId, // Use the proper ID
      date: dateIsoString,
      durationMinutes,
      status: "pending",
      paymentStatus: "unpaid",
      notes: notes,
      seriesId,
      recurrence,
      isFacturado: true, // Default to true
      createdAt: now,
      updatedAt: now,
      isDeleted: false,
    };

    const created = await this.saveWithRecurrence(appointment, serviceIds, recurrence);

    const client = await this.clientRepo.findById(clientId);
    if (client) {
      await this.scheduleNearestReminders(created, client.name);
    }
  }

  async listUpcoming() {
    return await this.appointmentRepo.findUpcoming();
  }

  /** The next pending appointment that has not ended yet, or null. */
  async getNextAppointment() {
    const [next] = await this.appointmentRepo.findUpcomingPending(new Date(), 1);
    return next ?? null;
  }

  async listBetweenDates(startDateIso: string, endDateIso: string) {
    return await this.appointmentRepo.findBetweenDates(
      startDateIso,
      endDateIso,
    );
  }

  async delete(id: string) {
    await this.appointmentRepo.softDelete(id);
    await this.notificationService.cancelNotificationAsync(id);
  }

  private async evaluateClientNewStatus(clientId: string) {
    const client = await this.clientRepo.findById(clientId);
    if (!client || !client.isNew) return; // If already old, nothing to do

    const metrics = await this.appointmentRepo.getClientMetrics(clientId);
    
    const now = new Date().toISOString();
    // Check if there is at least one paid appointment that is either completed or passed
    const hasCompletedAndPaid = metrics.history.some(
      (appt) => 
        appt.status !== "cancelled" && 
        appt.paymentStatus === "paid" &&
        (appt.status === "completed" || appt.date < now)
    );

    if (hasCompletedAndPaid) {
      client.isNew = false;
      await this.clientRepo.update(client);
    }
  }

  /**
   * `isFacturado` is only changed when given: un-paying keeps what was decided
   * when it was paid. Services and their prices are never touched here.
   */
  async updatePaymentStatus(
    id: string,
    status: "paid" | "unpaid",
    paymentMethod?: string,
    paymentMethodDetails?: string,
    isFacturado?: boolean,
  ) {
    await this.appointmentRepo.updatePaymentStatus(
      id,
      status,
      paymentMethod,
      paymentMethodDetails,
      isFacturado,
    );

    const appt = await this.appointmentRepo.findById(id);
    if (appt) {
      await this.evaluateClientNewStatus(appt.clientId);
    }
  }

  async updateStatus(
    id: string,
    status: "pending" | "completed" | "cancelled",
  ) {
    await this.appointmentRepo.updateStatus(id, status);
    const appt = await this.appointmentRepo.findById(id);

    if (status === "cancelled") {
      // A cancelled appointment must not keep its reminder.
      await this.notificationService.cancelNotificationAsync(id);
    } else if (status === "pending" && appt) {
      // Re-activated: bring the reminder back (skipped if already in the past).
      await this.scheduleReminder(appt, appt.clientName);
    }

    if (appt) {
      await this.evaluateClientNewStatus(appt.clientId);
    }
  }

  async update(
    id: string,
    dateIsoString: string,
    durationMinutes: number,
    serviceIds: SelectedService[],
    notes?: string,
  ) {
    if (!id) throw new Error("ID de turno requerido");
    if (!dateIsoString) throw new Error("Fecha del turno es requerida");
    if (serviceIds.length === 0)
      throw new Error("Selecciona al menos un servicio");
    this.assertValidPrices(serviceIds);

    const appt = await this.appointmentRepo.findById(id);
    if (!appt) throw new Error("Turno no encontrado");

    const updatedAppointment: Appointment = {
      id: appt.id,
      clientId: appt.clientId,
      date: dateIsoString,
      durationMinutes,
      status: appt.status,
      paymentStatus: appt.paymentStatus,
      paymentMethod: appt.paymentMethod,
      paymentMethodDetails: appt.paymentMethodDetails,
      notes,
      seriesId: appt.seriesId,
      recurrence: appt.recurrence,
      isFacturado: appt.isFacturado,
      createdAt: appt.createdAt,
      updatedAt: new Date().toISOString(),
      isDeleted: false,
    };

    await this.appointmentRepo.update(updatedAppointment, serviceIds);

    // Cancel old reminder and schedule new one
    await this.notificationService.cancelNotificationAsync(id);
    const client = await this.clientRepo.findById(appt.clientId);
    if (client) {
      await this.scheduleReminder(updatedAppointment, client.name);
    }
  }

  async getClientMetrics(clientId: string) {
    if (!clientId)
      throw new Error("Client ID es requerido para obtener métricas");
    return await this.appointmentRepo.getClientMetrics(clientId);
  }
}
