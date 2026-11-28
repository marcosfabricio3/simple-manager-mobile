import { getErrorMessage } from "@/src/application/errors/getErrorMessage";
import { AppointmentService } from "@/src/application/services/AppointmentService";
import { ClientService } from "@/src/application/services/ClientService";
import { AppointmentWithDetails } from "@/src/domain/entities/Appointment";
import { useCallback, useEffect, useMemo, useState } from "react";

export function useDashboard(selectedDate: Date = new Date()) {
  const apptService = useMemo(() => new AppointmentService(), []);
  const clientService = useMemo(() => new ClientService(), []);

  const [todayAppointments, setTodayAppointments] = useState<
    AppointmentWithDetails[]
  >([]);
  const [totalClients, setTotalClients] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      
      const startOfDay = new Date(selectedDate);
      startOfDay.setHours(0, 0, 0, 0);
      const endOfDay = new Date(selectedDate);
      endOfDay.setHours(23, 59, 59, 999);

      const [appts, clientsCount] = await Promise.all([
        apptService.listBetweenDates(startOfDay.toISOString(), endOfDay.toISOString()),
        clientService.getCountTotal(),
      ]);

      setTodayAppointments(appts);
      setTotalClients(clientsCount);
    } catch (error) {
      console.error("Error loading dashboard metrics:", getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [apptService, clientService, selectedDate]);

  useEffect(() => {
    load();
  }, [load]);

  return {
    todayAppointments,
    totalClients,
    loading,
    refresh: load,
  };
}
