import { encryptionService } from "../../application/services/EncryptionService";
import { localDayRange } from "../../application/utils/dateKey";
import { generateId } from "../../application/utils/id";
import {
  Appointment,
  AppointmentWithDetails,
} from "../../domain/entities/Appointment";
import { db } from "../database/database";

interface ServiceJsonRow {
  id: string;
  name: string;
  color: string;
  price: number;
}

interface AppointmentJoinedRow {
  id: string;
  clientId: string;
  date: string;
  durationMinutes: number;
  status: "pending" | "completed" | "cancelled";
  paymentStatus: "paid" | "unpaid";
  notes?: string;
  createdAt: string;
  updatedAt: string;
  isDeleted: number;
  seriesId: string;
  recurrence: "none" | "weekly" | "biweekly" | "monthly";
  paymentMethod?: string;
  paymentMethodDetails?: string;
  isFacturado: number;
  clientName: string;
  clientPhone?: string;
  clientIsNew: number;
  servicesJson: string; // From JSON_GROUP_ARRAY
  serviceId?: string;
  serviceName?: string;
  serviceDefaultPrice?: number;
  serviceColor?: string;
}

export type ServiceSelection = string | { serviceId: string; price: number | null };

/** One query for every list: appointments + client + a JSON array of services. */
const LIST_SELECT = `
  SELECT
      a.*,
      c.name as clientName,
      c.phone as clientPhone,
      c.isNew as clientIsNew,
      IFNULL(
          (
              SELECT json_group_array(
                  json_object(
                      'id', s.id,
                      'name', s.name,
                      'color', s.color,
                      'price', COALESCE(asPivot.customPrice, s.defaultPrice)
                  )
              )
              FROM appointment_services asPivot
              JOIN services s ON asPivot.serviceId = s.id
              WHERE asPivot.appointmentId = a.id
          ), '[]'
      ) as servicesJson
  FROM appointments a
  JOIN clients c ON a.clientId = c.id
`;

export class AppointmentRepository {
  /** Inserts one appointment and its services. The caller owns the transaction. */
  private async insertOne(
    appointment: Appointment,
    services: ServiceSelection[],
  ): Promise<void> {
    await db.runAsync(
      `INSERT INTO appointments (
          id, clientId, date, durationMinutes, status, paymentStatus, paymentMethod, paymentMethodDetails, isFacturado, notes, seriesId, recurrence, createdAt, updatedAt, isDeleted
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        appointment.id,
        appointment.clientId,
        appointment.date,
        appointment.durationMinutes,
        appointment.status,
        appointment.paymentStatus,
        appointment.paymentMethod || null,
        appointment.paymentMethodDetails || null,
        appointment.isFacturado ? 1 : 0,
        appointment.notes || null,
        appointment.seriesId,
        appointment.recurrence,
        appointment.createdAt,
        appointment.updatedAt,
        appointment.isDeleted ? 1 : 0,
      ],
    );

    await this.insertServices(appointment.id, services);
  }

  private async insertServices(
    appointmentId: string,
    services: ServiceSelection[],
  ): Promise<void> {
    for (const svc of services) {
      const sId = typeof svc === "string" ? svc : svc.serviceId;
      const sPrice = typeof svc === "string" ? null : svc.price;

      await db.runAsync(
        `INSERT INTO appointment_services (
            id, appointmentId, serviceId, customPrice, createdAt
        ) VALUES (?, ?, ?, ?, ?)`,
        [generateId(), appointmentId, sId, sPrice, new Date().toISOString()],
      );
    }
  }

  async create(
    appointment: Appointment,
    serviceIds: ServiceSelection[],
  ): Promise<void> {
    await db.withTransactionAsync(async () => {
      await this.insertOne(appointment, serviceIds);
    });
  }

  /** Saves a whole series in ONE transaction: either every date is saved or none. */
  async createMany(
    items: { appointment: Appointment; services: ServiceSelection[] }[],
  ): Promise<void> {
    await db.withTransactionAsync(async () => {
      for (const { appointment, services } of items) {
        await this.insertOne(appointment, services);
      }
    });
  }

  /**
   * Turns joined rows into appointments. Each distinct encrypted value is
   * decrypted once, so a client with 50 appointments costs 2 decryptions, not 100.
   */
  private async toDetails(
    rows: AppointmentJoinedRow[],
  ): Promise<AppointmentWithDetails[]> {
    const decrypted = new Map<string, Promise<string>>();
    const decryptOnce = (value: string) => {
      let result = decrypted.get(value);
      if (!result) {
        result = encryptionService.decrypt(value);
        decrypted.set(value, result);
      }
      return result;
    };

    return Promise.all(
      rows.map(async (r): Promise<AppointmentWithDetails> => {
        const services: ServiceJsonRow[] = JSON.parse(r.servicesJson);
        const totalPrice = services.reduce((sum, s) => sum + s.price, 0);

        return {
          id: r.id,
          clientId: r.clientId,
          date: r.date,
          durationMinutes: r.durationMinutes,
          status: r.status,
          paymentStatus: r.paymentStatus || "unpaid",
          paymentMethod: r.paymentMethod as any,
          paymentMethodDetails: r.paymentMethodDetails,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
          isDeleted: Boolean(r.isDeleted),
          notes: r.notes,
          clientName: await decryptOnce(r.clientName),
          clientPhone: r.clientPhone ? await decryptOnce(r.clientPhone) : undefined,
          clientIsNew: Boolean(r.clientIsNew),
          seriesId: r.seriesId,
          recurrence: r.recurrence,
          isFacturado: Boolean(r.isFacturado),
          services,
          totalPrice,
        };
      }),
    );
  }

  /** Everything from the start of today (local time) onwards. */
  async findUpcoming(): Promise<AppointmentWithDetails[]> {
    const rows = await db.getAllAsync<AppointmentJoinedRow>(
      `${LIST_SELECT}
        WHERE a.isDeleted = 0
          AND a.date >= ?
        ORDER BY a.date ASC`,
      [localDayRange().start.toISOString()],
    );
    return this.toDetails(rows);
  }

  /** The next pending appointments that have not ended yet, soonest first. */
  async findUpcomingPending(
    now: Date,
    limit: number,
  ): Promise<AppointmentWithDetails[]> {
    // No appointment lasts a day, so anything that started over 24h ago has ended.
    // That bound lets SQLite use the date index instead of reading old history.
    const earliestStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const rows = await db.getAllAsync<AppointmentJoinedRow>(
      `${LIST_SELECT}
        WHERE a.isDeleted = 0
          AND a.status = 'pending'
          AND a.date >= ?
          AND datetime(a.date, '+' || a.durationMinutes || ' minutes') > datetime(?)
        ORDER BY a.date ASC
        LIMIT ?`,
      [earliestStart.toISOString(), now.toISOString(), limit],
    );
    return this.toDetails(rows);
  }

  async softDelete(id: string) {
    await db.runAsync(`UPDATE appointments SET isDeleted = 1 WHERE id = ?`, [
      id,
    ]);
  }

  /** Appointments with start in [startDateIso, endDateIso). */
  async findBetweenDates(
    startDateIso: string,
    endDateIso: string,
  ): Promise<AppointmentWithDetails[]> {
    const rows = await db.getAllAsync<AppointmentJoinedRow>(
      `${LIST_SELECT}
        WHERE a.isDeleted = 0
          AND a.date >= ?
          AND a.date < ?
        ORDER BY a.date ASC`,
      [startDateIso, endDateIso],
    );
    return this.toDetails(rows);
  }

  async getClientMetrics(clientId: string) {
    const rows = await db.getAllAsync<AppointmentJoinedRow>(
      `${LIST_SELECT}
        WHERE a.isDeleted = 0
          AND a.clientId = ?
        ORDER BY a.date DESC`,
      [clientId],
    );
    const history = await this.toDetails(rows);

    const totalAppointments = history.filter(
      (h) => h.status !== "cancelled",
    ).length;
    const cancelledAppointments = history.filter(
      (h) => h.status === "cancelled",
    ).length;

    // Calculate debt only from active appointments (completed or pending) that remain unpaid
    const debtAppointments = history.filter(
      (h) => h.status !== "cancelled" && h.paymentStatus === "unpaid",
    );
    const totalDebt = debtAppointments.reduce(
      (sum, appt) => sum + appt.totalPrice,
      0,
    );

    // Calculate total spent from all active appointments that are paid
    const paidAppointments = history.filter(
      (h) => h.status !== "cancelled" && h.paymentStatus === "paid",
    );
    const totalSpent = paidAppointments.reduce(
      (sum, appt) => sum + appt.totalPrice,
      0,
    );

    // Find the next closest pending appointment, but ONLY if the date is in the future
    const nowISO = new Date().toISOString();
    const pendingAppointments = history.filter(
      (h) => h.status === "pending" && h.date > nowISO,
    );
    // since history is ordered DESC, pending closest to now would correspond to last or manual sort
    pendingAppointments.sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );
    const nextPending =
      pendingAppointments.length > 0 ? pendingAppointments[0].date : null;

    return {
      history,
      totalAppointments,
      cancelledAppointments,
      totalDebt,
      totalSpent,
      nextPending,
    };
  }

  async findById(id: string): Promise<AppointmentWithDetails | null> {
    const rawData = await db.getAllAsync<AppointmentJoinedRow>(
      `SELECT
        a.*,
        c.name as clientName,
        c.phone as clientPhone,
        c.isNew as clientIsNew,
        s.id as serviceId,
        s.name as serviceName,
        COALESCE(pivot.customPrice, s.defaultPrice) as serviceDefaultPrice,
        s.color as serviceColor
       FROM appointments a
       JOIN clients c ON a.clientId = c.id
       LEFT JOIN appointment_services pivot ON a.id = pivot.appointmentId
       LEFT JOIN services s ON pivot.serviceId = s.id
       WHERE a.id = ? AND a.isDeleted = 0`,
      [id],
    );

    if (rawData.length === 0) return null;

    const grouped = new Map<string, AppointmentWithDetails>();
    for (const row of rawData) {
      if (!grouped.has(row.id)) {
        grouped.set(row.id, {
          id: row.id,
          clientId: row.clientId,
          date: row.date,
          durationMinutes: row.durationMinutes,
          status: row.status,
          paymentStatus: row.paymentStatus,
          paymentMethod: row.paymentMethod as any,
          paymentMethodDetails: row.paymentMethodDetails,
          notes: row.notes,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          isDeleted: row.isDeleted === 1,
          clientName: row.clientName,
          clientPhone: row.clientPhone,
          clientIsNew: Boolean(row.clientIsNew),
          seriesId: row.seriesId,
          recurrence: row.recurrence,
          isFacturado: row.isFacturado === 1,
          services: [],
          totalPrice: 0,
        });
      }

      if (row.serviceId && row.serviceName) {
        grouped.get(row.id)!.services.push({
          id: row.serviceId,
          name: row.serviceName,
          price: row.serviceDefaultPrice || 0,
          color: row.serviceColor || "#000",
        });
        grouped.get(row.id)!.totalPrice += row.serviceDefaultPrice || 0;
      }
    }

    const firstEntry = Array.from(grouped.values())[0];
    if (firstEntry) {
      firstEntry.clientName = await encryptionService.decrypt(firstEntry.clientName);
      if (firstEntry.clientPhone) {
        firstEntry.clientPhone = await encryptionService.decrypt(firstEntry.clientPhone);
      }
    }

    return firstEntry;
  }

  /**
   * One UPDATE, touching only the payment fields. Services and their prices are
   * not rewritten. `isFacturado` is only changed when a value is given.
   */
  async updatePaymentStatus(
    id: string,
    paymentStatus: "paid" | "unpaid",
    paymentMethod?: string,
    paymentMethodDetails?: string,
    isFacturado?: boolean,
  ) {
    await db.runAsync(
      `UPDATE appointments
       SET paymentStatus = ?,
           paymentMethod = ?,
           paymentMethodDetails = ?,
           isFacturado = COALESCE(?, isFacturado),
           updatedAt = ?
       WHERE id = ?`,
      [
        paymentStatus,
        paymentMethod || null,
        paymentMethodDetails || null,
        isFacturado === undefined ? null : isFacturado ? 1 : 0,
        new Date().toISOString(),
        id,
      ],
    );
  }

  async updateStatus(
    id: string,
    status: "pending" | "completed" | "cancelled",
  ) {
    await db.runAsync(`UPDATE appointments SET status = ? WHERE id = ?`, [
      status,
      id,
    ]);
  }

  async update(appointment: Appointment, serviceIds: ServiceSelection[]): Promise<void> {
    await db.withTransactionAsync(async () => {
      // 1. Update Appointment
      await db.runAsync(
        `UPDATE appointments
         SET clientId = ?, date = ?, durationMinutes = ?, status = ?, paymentStatus = ?, paymentMethod = ?, paymentMethodDetails = ?, isFacturado = ?, notes = ?, seriesId = ?, recurrence = ?, updatedAt = ?, isDeleted = ?
         WHERE id = ?`,
        [
          appointment.clientId,
          appointment.date,
          appointment.durationMinutes,
          appointment.status,
          appointment.paymentStatus,
          appointment.paymentMethod || null,
          appointment.paymentMethodDetails || null,
          appointment.isFacturado ? 1 : 0,
          appointment.notes || null,
          appointment.seriesId,
          appointment.recurrence,
          appointment.updatedAt,
          appointment.isDeleted ? 1 : 0,
          appointment.id,
        ],
      );

      // 2. Replace the services of this appointment
      await db.runAsync(
        `DELETE FROM appointment_services WHERE appointmentId = ?`,
        [appointment.id],
      );
      await this.insertServices(appointment.id, serviceIds);
    });
  }
}
