import { Colors } from "@/constants/theme";
import { useSettingsStore } from "@/src/application/state/useSettingsStore";
import { AppointmentCard } from "@/src/presentation/components/AppointmentCard";
import { EmptyState } from "@/src/presentation/components/EmptyState";
import { useMonthlyAppointments } from "@/src/presentation/hooks/useMonthlyAppointments";
import { useI18n } from "@/src/presentation/translations/useI18n";
import { MaterialIcons } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Alert,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useAppointmentActions } from "@/src/presentation/hooks/useAppointmentActions";
import { useSafeTopPadding } from "@/src/presentation/hooks/useSafeTopPadding";
import { PaymentMethodModal } from "@/src/presentation/components/PaymentMethodModal";
import { AppointmentWithDetails } from "@/src/domain/entities/Appointment";
import {
  Calendar,
  CalendarProvider,
  DateData,
  LocaleConfig
} from "react-native-calendars";

// Configure Locales
LocaleConfig.locales['es'] = {
  monthNames: ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'],
  monthNamesShort: ['Ene.', 'Feb.', 'Mar.', 'Abr.', 'May.', 'Jun.', 'Jul.', 'Ago.', 'Sep.', 'Oct.', 'Nov.', 'Dic.'],
  dayNames: ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'],
  dayNamesShort: ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'],
  today: 'Hoy'
};
LocaleConfig.locales['en'] = {
  monthNames: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  monthNamesShort: ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May.', 'Jun.', 'Jul.', 'Aug.', 'Sep.', 'Oct.', 'Nov.', 'Dec.'],
  dayNames: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  dayNamesShort: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  today: 'Today'
};
import { format, addMinutes, startOfWeek, addDays, subDays } from "date-fns";
import { localDateKey } from "@/src/application/utils/dateKey";
import { formatMoney } from "@/src/application/utils/price";
import { WeekStrip } from "@/src/presentation/components/WeekStrip";
import { WeekGrid } from "@/src/presentation/components/WeekGrid";
import { MonthYearPicker } from "@/src/presentation/components/MonthYearPicker";

type ViewMode = "day" | "week" | "month";

export default function AppointmentsListScreen() {
  const { appointments, loadMonth, loadRange, loading } = useMonthlyAppointments();
  const { deleteAppointmentWithPrompt, togglePaymentStatus } = useAppointmentActions();
  const { darkMode, language } = useSettingsStore();
  const { t } = useI18n();
  const paddingTop = useSafeTopPadding();

  const theme = darkMode ? "dark" : "light";
  const colors = Colors[theme];

  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [currentYear, setCurrentYear] = useState(new Date().getFullYear());
  const [currentMonth, setCurrentMonth] = useState(new Date().getMonth() + 1);
  const [viewMode, setViewMode] = useState<ViewMode>("day");
  const [pickerVisible, setPickerVisible] = useState(false);
  // Appointment waiting for the user to pick how it was paid.
  const [paymentTarget, setPaymentTarget] = useState<AppointmentWithDetails | null>(null);
  // Month the calendar should open on after a picker jump (null = follow selectedDate).
  const [monthAnchor, setMonthAnchor] = useState<string | null>(null);
  // Bumped on every jump so the month calendar re-opens on the new month.
  const [jumpKey, setJumpKey] = useState(0);
  const { freeBillingEnabled, freeBillingPaymentMethods } = useSettingsStore();

  // Monday-based week containing the selected date (used by the week view).
  const weekStartMs = useMemo(
    () =>
      startOfWeek(new Date(selectedDate + "T12:00:00"), {
        weekStartsOn: 1,
      }).getTime(),
    [selectedDate],
  );

  // Single place that decides what data to fetch for the current view.
  // Day and week views load the 7 days of the selected week (the day view's
  // week strip shows counts for all of them, and a week may cross two
  // months); the month view loads the month in currentYear/currentMonth.
  const reload = useCallback(
    (force = false) => {
      if (viewMode === "month") {
        loadMonth(currentYear, currentMonth, force);
      } else {
        const start = new Date(weekStartMs);
        loadRange(start, addDays(start, 7), force);
      }
    },
    [viewMode, weekStartMs, currentYear, currentMonth, loadRange, loadMonth],
  );

  useFocusEffect(
    useCallback(() => {
      // Update locale dynamically
      LocaleConfig.defaultLocale = language;
      reload(true);
    }, [language, reload]),
  );

  // Only the month view lets the user move to another month without
  // changing the selected date, so only there does a month change matter.
  const onMonthChange = useCallback(
    (date: { year: number; month: number }) => {
      if (viewMode !== "month") return;
      setCurrentYear(date.year);
      setCurrentMonth(date.month);
    },
    [viewMode],
  );

  const onDateChanged = useCallback((date: string) => {
    setSelectedDate(date);
    setMonthAnchor(null);
    const [year, month] = date.split("-").map(Number);
    setCurrentYear(year);
    setCurrentMonth(month);
  }, []);

  const changeViewMode = useCallback(
    (mode: ViewMode) => {
      // Re-sync the loaded month with the selected date, since the month
      // view may have been swiped to a different month.
      const [year, month] = selectedDate.split("-").map(Number);
      setCurrentYear(year);
      setCurrentMonth(month);
      setViewMode(mode);
    },
    [selectedDate],
  );

  const stepDays = viewMode === "week" ? 7 : 1;

  const handlePrev = useCallback(() => {
    const current = new Date(selectedDate + "T12:00:00");
    onDateChanged(format(subDays(current, stepDays), "yyyy-MM-dd"));
  }, [selectedDate, stepDays, onDateChanged]);

  const handleNext = useCallback(() => {
    const current = new Date(selectedDate + "T12:00:00");
    onDateChanged(format(addDays(current, stepDays), "yyyy-MM-dd"));
  }, [selectedDate, stepDays, onDateChanged]);

  const handleToday = useCallback(() => {
    onDateChanged(format(new Date(), "yyyy-MM-dd"));
    setJumpKey((k) => k + 1);
  }, [onDateChanged]);

  const handlePickMonth = useCallback((year: number, month: number) => {
    setCurrentYear(year);
    setCurrentMonth(month);
    setMonthAnchor(`${year}-${String(month).padStart(2, "0")}-01`);
    setJumpKey((k) => k + 1);
    setPickerVisible(false);
  }, []);

  const monthName = (month: number) =>
    LocaleConfig.locales[language].monthNames[month - 1];
  const showMonthToday =
    currentYear !== today.getFullYear() || currentMonth !== today.getMonth() + 1;

  const countsByDate = useMemo(() => {
    const counts: Record<string, number> = {};
    appointments.forEach((app) => {
      if (app.status === "cancelled") return;
      const key = localDateKey(app.date);
      counts[key] = (counts[key] ?? 0) + 1;
    });
    return counts;
  }, [appointments]);

  // Day view title: short month + year, e.g. "Nov 2026".
  const dayLabel = useMemo(() => {
    const [year, month] = selectedDate.split("-").map(Number);
    const shortMonth = LocaleConfig.locales[language].monthNamesShort[month - 1];
    return `${shortMonth.replace(".", "")} ${year}`;
  }, [selectedDate, language]);

  const weekLabel = useMemo(() => {
    const start = new Date(weekStartMs);
    const end = addDays(start, 6);
    const locale = language === "es" ? "es-ES" : "en-US";
    const fmt = (d: Date, withMonth: boolean) =>
      d.toLocaleDateString(
        locale,
        withMonth ? { day: "numeric", month: "short" } : { day: "numeric" },
      );
    const sameMonth = start.getMonth() === end.getMonth();
    return `${fmt(start, !sameMonth)} – ${fmt(end, true)}`;
  }, [weekStartMs, language]);

  const markedDates = useMemo(() => {
    const marks: Record<string, any> = {};
    appointments.forEach((app) => {
      const dateKey = localDateKey(app.date);
      marks[dateKey] = { marked: true, dotColor: colors.secondary };
    });
    // Highlight selected date
    marks[selectedDate] = {
      ...(marks[selectedDate] || {}),
      selected: true,
      selectedColor: colors.primary,
    };
    return marks;
  }, [appointments, selectedDate, colors]);

  const calendarTheme = useMemo(
    () => ({
      backgroundColor: colors.background,
      calendarBackground: colors.background,
      textSectionTitleColor: colors.subtext,
      selectedDayBackgroundColor: colors.primary,
      selectedDayTextColor: "#ffffff",
      todayTextColor: colors.primary,
      dayTextColor: colors.text,
      textDisabledColor: darkMode ? "#374151" : "#E5E7EB",
      dotColor: colors.secondary,
      selectedDotColor: "#ffffff",
      arrowColor: colors.primary,
      monthTextColor: colors.text,
      indicatorColor: colors.primary,
      textDayFontWeight: "600" as const,
      textMonthFontWeight: "900" as const,
      textDayHeaderFontWeight: "700" as const,
      textDayFontSize: 18,
      textMonthFontSize: 24,
      textDayHeaderFontSize: 14,
      weekVerticalMargin: 20,
    }),
    [colors, darkMode],
  );

  const timelineEvents = useMemo(() => {
    return appointments.map((app) => {
      const startDate = new Date(app.date);
      const endDate = addMinutes(startDate, app.durationMinutes);
      
      return {
        id: app.id,
        start: format(startDate, "yyyy-MM-dd HH:mm:ss"),
        end: format(endDate, "yyyy-MM-dd HH:mm:ss"),
        title: app.clientName,
        summary: app.services.map(s => s.name).join(", "),
        color: app.services[0]?.color || colors.primary,
        paymentStatus: app.paymentStatus,
        totalPrice: app.totalPrice
      };
    });
  }, [appointments, colors.primary]);

  const isWeekView = viewMode === "week";

  const gridColors = useMemo(
    () => ({
      text: colors.text,
      subtext: colors.subtext,
      primary: colors.primary,
      background: colors.background,
      lineColor: darkMode ? "#374151" : "#E5E7EB",
    }),
    [colors, darkMode],
  );

  const weekDays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        format(addDays(new Date(weekStartMs), i), "yyyy-MM-dd"),
      ),
    [weekStartMs],
  );

  // Shared by the day timeline and the week grid.
  const handleEventPress = (event: any) => {
    const appointment = appointments.find((a) => a.id === event.id);
    if (!appointment) return;

    Alert.alert(
      `${appointment.clientName}`,
      `${t.appointments.date}: ${localDateKey(appointment.date)}`,
      [
        {
          text: t.common.edit,
          onPress: () => router.push(`/appointments/edit?id=${appointment.id}`),
        },
        {
          text: appointment.paymentStatus === "paid" ? t.clientProfile.markAsUnpaid : t.clientProfile.markAsPaid,
          onPress: () => {
            if (appointment.paymentStatus === "unpaid") {
              // Same flow as the appointment card: ask for the payment method first.
              setPaymentTarget(appointment);
            } else {
              togglePaymentStatus(appointment, () => reload(true));
            }
          },
        },
        {
          text: t.common.delete,
          onPress: () => deleteAppointmentWithPrompt(appointment.id, () => reload(true)),
          style: "destructive",
        },
      ],
    );
  };

  const renderEventBlock = (event: any) => (
    <View
      accessible={true}
      accessibilityLabel={`${event.start.split(" ")[1].substring(0, 5)} - ${event.title}, ${event.summary}`}
      accessibilityRole="button"
      style={[
        styles.customEvent,
        { backgroundColor: event.color, borderColor: event.color },
      ]}
    >
      <Text numberOfLines={1} style={styles.eventTitle}>
        {event.title}
      </Text>

      <Text numberOfLines={1} style={styles.eventSummary}>
        {event.summary}
      </Text>

      <View style={styles.eventFooter}>
        <Text style={styles.eventTime}>
          ${formatMoney(event.totalPrice)} • {event.start.split(" ")[1].substring(0, 5)}
        </Text>
        {event.paymentStatus === "paid" && (
          <View style={{ marginLeft: 4 }}>
            <MaterialIcons name="check-circle" size={12} color="white" style={{ opacity: 0.9 }} />
          </View>
        )}
      </View>
    </View>
  );

  return (
    <CalendarProvider
      date={selectedDate}
      onDateChanged={onDateChanged}
      onMonthChange={onMonthChange}
    >
      <View
        style={[
          styles.container,
          {
            backgroundColor: colors.background,
            paddingTop,
          },
        ]}
      >
        <StatusBar barStyle={darkMode ? "light-content" : "dark-content"} />

        <View style={styles.headerRow}>
          <View style={styles.listHeader}>
            <Text style={[styles.listTitle, { color: colors.text }]}>
              {t.calendar.title}
            </Text>
            {viewMode === "month" ? (
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => setPickerVisible(true)}
                  accessibilityRole="button"
                  style={{ flexDirection: "row", alignItems: "center" }}
                >
                  <Text style={[styles.listSub, { color: colors.subtext, textTransform: 'none' }]}>
                    {monthName(currentMonth)} {currentYear}
                  </Text>
                  <MaterialIcons name="arrow-drop-down" size={22} color={colors.primary} />
                </TouchableOpacity>
                {showMonthToday && (
                  <TouchableOpacity
                    onPress={handleToday}
                    accessibilityRole="button"
                    style={{ paddingHorizontal: 8, paddingVertical: 4, marginLeft: 4 }}
                  >
                    <Text style={{ color: colors.primary, fontSize: 13, fontWeight: "800" }}>
                      {t.common.today}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <TouchableOpacity
                  onPress={handlePrev}
                  accessibilityRole="button"
                  style={{ padding: 4, marginRight: 4 }}
                >
                  <MaterialIcons name="chevron-left" size={24} color={colors.primary} />
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => changeViewMode("month")}
                  style={{ flexDirection: "row", alignItems: "center" }}
                >
                  <Text style={[styles.listSub, { color: colors.subtext }]}>
                    {viewMode === "week" ? weekLabel : dayLabel}
                  </Text>
                  <MaterialIcons 
                    name="calendar-today" 
                    size={14} 
                    color={colors.primary} 
                    style={{ marginLeft: 6, opacity: 0.8 }} 
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleNext}
                  accessibilityRole="button"
                  style={{ padding: 4, marginLeft: 4 }}
                >
                  <MaterialIcons name="chevron-right" size={24} color={colors.primary} />
                </TouchableOpacity>

                {selectedDate !== todayStr && (
                  <TouchableOpacity
                    onPress={handleToday}
                    accessibilityRole="button"
                    style={{ paddingHorizontal: 6, paddingVertical: 4, marginLeft: 2 }}
                  >
                    <Text style={{ color: colors.primary, fontSize: 13, fontWeight: "800" }}>
                      {t.common.today}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
          <View style={[styles.toggleContainer, { backgroundColor: colors.secondaryBackground }]}>
            {(
              [
                { mode: "day", label: t.common.day },
                { mode: "week", label: t.common.shortWeek },
                { mode: "month", label: t.common.shortMonth },
              ] as { mode: ViewMode; label: string }[]
            ).map(({ mode, label }) => (
              <TouchableOpacity
                key={mode}
                onPress={() => changeViewMode(mode)}
                style={[styles.toggleBtn, viewMode === mode && { backgroundColor: colors.primary, shadowColor: colors.primary, shadowOpacity: 0.3, shadowRadius: 4, elevation: 4 }]}
              >
                <Text style={[styles.toggleText, { color: viewMode === mode ? "white" : colors.subtext }]}>
                  {label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <TouchableOpacity
            activeOpacity={0.7}
            style={[
              styles.headerAddBtnFixed, 
              { backgroundColor: colors.primary, marginLeft: 8 }
            ]}
            onPress={() =>
              router.push(`/appointments/create?date=${selectedDate}`)
            }
          >
            <MaterialIcons name="add" size={24} color="white" />
          </TouchableOpacity>
        </View>

        <View style={styles.contentWrapper}>
          {viewMode === "month" ? (
            <View style={styles.fullscreenCalendar}>
              <Calendar
                key={`calendar-${theme}-${language}-${jumpKey}`}
                current={monthAnchor ?? selectedDate}
                markedDates={markedDates}
                theme={{
                  ...calendarTheme,
                  weekVerticalMargin: 22,
                  'stylesheet.calendar.main': {
                    container: {
                      paddingLeft: 10,
                      paddingRight: 10,
                      backgroundColor: colors.background,
                      flex: 1,
                    },
                    week: {
                      marginVertical: 18,
                      flexDirection: 'row',
                      justifyContent: 'space-around'
                    }
                  },
                  'stylesheet.calendar.header': {
                    header: {
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      paddingLeft: 10,
                      paddingRight: 10,
                      marginTop: 15,
                      marginBottom: 15,
                      alignItems: 'center'
                    },
                    monthText: {
                      fontSize: 26,
                      fontWeight: '900',
                      color: colors.text,
                      margin: 20
                    },
                    week: {
                      marginTop: 25,
                      marginBottom: 15,
                      flexDirection: 'row',
                      justifyContent: 'space-around'
                    }
                  }
                } as any}
                onMonthChange={(month: any) => {
                  onMonthChange(month);
                }}
                onDayPress={(day: DateData) => {
                  onDateChanged(day.dateString);
                  setViewMode("day");
                }}
                firstDay={1}
                enableSwipeMonths={true}
                // A plain Text (not a nested TouchableOpacity): the library wraps the
                // header in an accessibility-hidden container and Android did not draw
                // a touchable there. Text with onPress keeps it tappable.
                renderHeader={() => (
                  <Text
                    onPress={() => setPickerVisible(true)}
                    accessibilityRole="button"
                    style={{
                      fontSize: 26,
                      fontWeight: "900",
                      color: colors.text,
                      marginVertical: 10,
                    }}
                  >
                    {monthName(currentMonth)} {currentYear}{" "}
                    <MaterialIcons name="arrow-drop-down" size={30} color={colors.primary} />
                  </Text>
                )}
                style={{ flex: 1 }}
              />
            </View>
          ) : isWeekView ? (
            <WeekGrid
              key={`week-${weekStartMs}`}
              days={weekDays}
              events={timelineEvents}
              selectedDate={selectedDate}
              language={language}
              colors={gridColors}
              renderEvent={renderEventBlock}
              onEventPress={handleEventPress}
              onSelectDate={(date) => {
                // Tapping a column header jumps to that day.
                onDateChanged(date);
                setViewMode("day");
              }}
            />
          ) : (
            <View style={{ flex: 1 }}>
              <WeekStrip
                selectedDate={selectedDate}
                countsByDate={countsByDate}
                language={language}
                colors={colors}
                onSelectDate={onDateChanged}
              />
              <WeekGrid
                key={`day-${selectedDate}`}
                days={[selectedDate]}
                events={timelineEvents}
                selectedDate={selectedDate}
                language={language}
                visibleColumns={1}
                showHeader={false}
                colors={gridColors}
                renderEvent={renderEventBlock}
                onEventPress={handleEventPress}
                onSelectDate={onDateChanged}
              />
            </View>
          )}
        </View>
      </View>
      <PaymentMethodModal
        visible={paymentTarget !== null}
        onClose={() => setPaymentTarget(null)}
        onConfirm={(method, details) => {
          const target = paymentTarget;
          if (!target) return;
          const markPaid = (isFacturado: boolean) =>
            togglePaymentStatus(target, () => reload(true), method, details, isFacturado);

          const needsBillingPrompt =
            freeBillingEnabled && (freeBillingPaymentMethods || []).includes(method);

          if (needsBillingPrompt) {
            Alert.alert(t.common.isFacturado, "", [
              { text: t.common.no, onPress: () => markPaid(false) },
              { text: t.common.yes, onPress: () => markPaid(true) },
            ]);
          } else {
            markPaid(true);
          }
        }}
      />

      <MonthYearPicker
        visible={pickerVisible}
        month={currentMonth}
        year={currentYear}
        language={language}
        colors={colors}
        onSelect={handlePickMonth}
        onClose={() => setPickerVisible(false)}
      />
    </CalendarProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  calendarContainer: {
    paddingBottom: 8,
    backgroundColor: "transparent",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  listHeader: {
    flex: 1,
    paddingVertical: 4,
  },
  headerAddBtnFixed: {
    padding: 10,
    borderRadius: 16,
    justifyContent: "center",
    alignItems: "center",
    zIndex: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
  },
  listTitle: {
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: -0.5,
  },
  listSub: {
    fontSize: 14,
    fontWeight: "700",
    textTransform: "capitalize",
    marginTop: 2,
  },
  toggleContainer: {
    flexDirection: "row",
    borderRadius: 14,
    padding: 4,
    alignItems: "center",
  },
  toggleBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 11,
    minWidth: 45,
    alignItems: "center",
    justifyContent: "center",
  },
  toggleText: {
    fontSize: 12,
    fontWeight: "800",
  },
  contentWrapper: {
    flex: 1,
    overflow: "hidden",
  },
  fullscreenCalendar: {
    flex: 1,
    paddingTop: 10,
  },
  statusBox: {
    flex: 1,
    paddingTop: 40,
    alignItems: "center",
  },
  customEvent: {
    flex: 1,
    borderRadius: 10,
    padding: 8,
    borderLeftWidth: 5,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
    marginRight: 4,
  },
  eventTitle: {
    color: "white",
    fontSize: 12,
    fontWeight: "900",
    marginBottom: 2,
  },
  eventSummary: {
    color: "white",
    fontSize: 10,
    opacity: 0.9,
    fontWeight: "600",
    lineHeight: 12,
  },
  eventFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: "auto",
    paddingTop: 4,
  },
  eventTime: {
    color: "white",
    fontSize: 9,
    opacity: 0.85,
    fontWeight: "700",
  },
});
