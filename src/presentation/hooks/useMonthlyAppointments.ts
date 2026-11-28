import { AppointmentService } from "@/src/application/services/AppointmentService";
import { AppointmentWithDetails } from "@/src/domain/entities/Appointment";
import { useCallback, useMemo, useRef, useState } from "react";

export function useMonthlyAppointments() {
  const serviceManager = useMemo(() => new AppointmentService(), []);
  const [appointments, setAppointments] = useState<AppointmentWithDetails[]>(
    [],
  );
  const [loading, setLoading] = useState(false);
  const lastLoadedKeyRef = useRef("");

  // Loads appointments in [start, end). Skips the fetch if the same range
  // is already in state, unless forced.
  const loadRange = useCallback(
    async (start: Date, end: Date, force = false) => {
      const key = `${start.getTime()}-${end.getTime()}`;
      if (!force && lastLoadedKeyRef.current === key) {
        return;
      }

      try {
        setLoading(true);
        const data = await serviceManager.listBetweenDates(
          start.toISOString(),
          end.toISOString(),
        );

        lastLoadedKeyRef.current = key;
        setAppointments(data);
      } catch (error) {
        console.error(error);
      } finally {
        setLoading(false);
      }
    },
    [serviceManager],
  );

  const loadMonth = useCallback(
    (year: number, month: number, force = false) =>
      loadRange(
        new Date(year, month - 1, 1),
        new Date(year, month, 1), // First day of next month
        force,
      ),
    [loadRange],
  );

  return {
    appointments,
    loading,
    loadMonth,
    loadRange,
  };
}
