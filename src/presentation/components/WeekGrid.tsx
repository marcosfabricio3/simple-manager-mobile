import { packDayEvents } from "@/src/presentation/utils/weekLayout";
import { format } from "date-fns";
import { ReactElement, memo, useEffect, useMemo, useRef } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";

export interface WeekGridEvent {
  id: string;
  /** "yyyy-MM-dd HH:mm:ss" */
  start: string;
  /** "yyyy-MM-dd HH:mm:ss" */
  end: string;
  [key: string]: any;
}

interface WeekGridProps {
  /** The 7 days to show, "yyyy-MM-dd", in order. */
  days: string[];
  events: WeekGridEvent[];
  selectedDate: string;
  language: "es" | "en";
  startHour?: number;
  endHour?: number;
  /** How many day columns fit on screen before the grid scrolls sideways. */
  visibleColumns?: number;
  /** Show the day header row (hide it for a single-day view). */
  showHeader?: boolean;
  colors: {
    text: string;
    subtext: string;
    primary: string;
    background: string;
    lineColor: string;
  };
  renderEvent: (event: WeekGridEvent) => ReactElement;
  onEventPress: (event: WeekGridEvent) => void;
  onSelectDate: (date: string) => void;
}

const HOURS_WIDTH = 44;
const HEADER_HEIGHT = 56;
const HOUR_HEIGHT = 100;
const SLOT_HEIGHT = HOUR_HEIGHT / 2; // a label and a line every 30 minutes
const VERTICAL_PADDING = 10;
const MIN_EVENT_HEIGHT = 28;

const WEEKDAYS = {
  es: ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"],
  en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
};

function WeekGridComponent({
  days,
  events,
  selectedDate,
  language,
  startHour = 7,
  endHour = 23,
  visibleColumns = 3,
  showHeader = true,
  colors,
  renderEvent,
  onEventPress,
  onSelectDate,
}: WeekGridProps) {
  const { width: screenWidth } = useWindowDimensions();
  const columnWidth = Math.floor((screenWidth - HOURS_WIDTH) / visibleColumns);
  const headerHeight = showHeader ? HEADER_HEIGHT : 0;
  const gridHeight = (endHour - startHour) * HOUR_HEIGHT;
  const todayKey = format(new Date(), "yyyy-MM-dd");

  const hoursRef = useRef<ScrollView>(null);
  const gridRef = useRef<ScrollView>(null);
  const sideRef = useRef<ScrollView>(null);

  const columns = useMemo(
    () =>
      days.map((day) =>
        packDayEvents(events.filter((e) => e.start.slice(0, 10) === day)),
      ),
    [days, events],
  );

  // On mount: bring the selected day into view.
  useEffect(() => {
    const dayIndex = Math.max(0, days.indexOf(selectedDate));
    const timer = setTimeout(() => {
      sideRef.current?.scrollTo({ x: dayIndex * columnWidth, animated: false });
    }, 0);
    return () => clearTimeout(timer);
    // Only on mount: the parent remounts this grid when the week changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Bring the first appointment into view. The data usually arrives AFTER the
  // grid opens, so this runs again when appointments first show up (once), and
  // never after that, so it does not fight the user's own scrolling.
  const positioned = useRef<"none" | "default" | "events">("none");
  useEffect(() => {
    if (positioned.current === "events") return;

    const firstMin = columns
      .flat()
      .reduce((min, p) => Math.min(min, p.startMin), Infinity);
    const hasEvents = firstMin !== Infinity;
    if (!hasEvents && positioned.current === "default") return;
    positioned.current = hasEvents ? "events" : "default";

    const firstTop = hasEvents
      ? ((firstMin - startHour * 60) / 60) * HOUR_HEIGHT
      : (8 - startHour) * HOUR_HEIGHT;
    const timer = setTimeout(() => {
      gridRef.current?.scrollTo({
        y: Math.max(0, firstTop - HOUR_HEIGHT),
        animated: false,
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [columns, startHour]);

  // One slot every 30 minutes, from startHour:00 up to and including endHour:00.
  const slots = Array.from({ length: (endHour - startHour) * 2 + 1 }, (_, i) => {
    const totalMin = startHour * 60 + i * 30;
    const hh = String(Math.floor(totalMin / 60)).padStart(2, "0");
    const mm = String(totalMin % 60).padStart(2, "0");
    return { label: `${hh}:${mm}`, isHalf: i % 2 === 1 };
  });
  const now = new Date();
  const nowTop = ((now.getHours() * 60 + now.getMinutes() - startHour * 60) / 60) * HOUR_HEIGHT;

  return (
    <View style={styles.root}>
      {/* Fixed hours column, vertically synced with the grid */}
      <View style={{ width: HOURS_WIDTH }}>
        <View style={{ height: headerHeight }} />
        <ScrollView
          ref={hoursRef}
          scrollEnabled={false}
          showsVerticalScrollIndicator={false}
        >
          <View style={{ height: gridHeight + VERTICAL_PADDING * 2 }}>
            {slots.map(({ label, isHalf }, i) => (
              <Text
                key={label}
                style={[
                  styles.hourLabel,
                  isHalf && styles.halfHourLabel,
                  { top: VERTICAL_PADDING + i * SLOT_HEIGHT - 8, color: colors.subtext },
                ]}
              >
                {label}
              </Text>
            ))}
          </View>
        </ScrollView>
      </View>

      <ScrollView
        ref={sideRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        scrollEnabled={days.length > visibleColumns}
        decelerationRate="fast"
        snapToInterval={columnWidth}
        snapToAlignment="start"
      >
        <View style={{ width: columnWidth * days.length }}>
          {/* Day headers */}
          {showHeader && (
          <View style={[styles.headerRow, { height: HEADER_HEIGHT }]}>
            {days.map((day, i) => {
              const isToday = day === todayKey;
              const isSelected = day === selectedDate;
              return (
                <TouchableOpacity
                  key={day}
                  activeOpacity={0.7}
                  onPress={() => onSelectDate(day)}
                  accessibilityRole="button"
                  accessibilityLabel={day}
                  style={[styles.headerCell, { width: columnWidth }]}
                >
                  <Text
                    style={[
                      styles.headerWeekday,
                      { color: isToday || isSelected ? colors.primary : colors.subtext },
                    ]}
                  >
                    {WEEKDAYS[language][i]}
                  </Text>
                  <View
                    style={[
                      styles.headerDay,
                      isToday && { backgroundColor: colors.primary },
                      !isToday && isSelected && { borderColor: colors.primary, borderWidth: 1.5 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.headerDayText,
                        { color: isToday ? "white" : colors.text },
                      ]}
                    >
                      {format(new Date(day + "T12:00:00"), "d")}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
          )}

          {/* Vertical scroll of the day columns */}
          <ScrollView
            ref={gridRef}
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={16}
            onScroll={(e) =>
              hoursRef.current?.scrollTo({
                y: e.nativeEvent.contentOffset.y,
                animated: false,
              })
            }
          >
            <View
              style={{
                height: gridHeight + VERTICAL_PADDING * 2,
                width: columnWidth * days.length,
              }}
            >
              {slots.map(({ label, isHalf }, i) => (
                <View
                  key={label}
                  style={[
                    styles.hourLine,
                    { pointerEvents: "none" },
                    isHalf && styles.halfHourLine,
                    { top: VERTICAL_PADDING + i * SLOT_HEIGHT, backgroundColor: colors.lineColor },
                  ]}
                />
              ))}

              {days.map((day, dayIndex) => (
                <View
                  key={day}
                  style={[
                    styles.dayColumn,
                    {
                      left: dayIndex * columnWidth,
                      width: columnWidth,
                      borderLeftColor: colors.lineColor,
                    },
                  ]}
                >
                  {columns[dayIndex].map(({ event, startMin, endMin, lane, lanes }) => {
                    const top =
                      VERTICAL_PADDING +
                      Math.max(0, ((startMin - startHour * 60) / 60) * HOUR_HEIGHT);
                    const bottom = Math.min(
                      VERTICAL_PADDING + gridHeight,
                      VERTICAL_PADDING + ((endMin - startHour * 60) / 60) * HOUR_HEIGHT,
                    );
                    const slot = (columnWidth - 2) / lanes;
                    return (
                      <TouchableOpacity
                        key={event.id}
                        activeOpacity={0.8}
                        onPress={() => onEventPress(event)}
                        style={{
                          position: "absolute",
                          top,
                          height: Math.max(MIN_EVENT_HEIGHT, bottom - top),
                          left: lane * slot + 1,
                          width: slot - 2,
                        }}
                      >
                        {renderEvent(event)}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ))}

              {days.includes(todayKey) && nowTop >= 0 && nowTop <= gridHeight && (
                <View
                  style={[
                    styles.nowLine,
                    { pointerEvents: "none" },
                    {
                      top: VERTICAL_PADDING + nowTop,
                      left: days.indexOf(todayKey) * columnWidth,
                      width: columnWidth,
                      backgroundColor: colors.primary,
                    },
                  ]}
                />
              )}
            </View>
          </ScrollView>
        </View>
      </ScrollView>
    </View>
  );
}

export const WeekGrid = memo(WeekGridComponent);

const styles = StyleSheet.create({
  root: {
    flex: 1,
    flexDirection: "row",
  },
  hourLabel: {
    position: "absolute",
    left: 0,
    right: 6,
    textAlign: "right",
    fontSize: 11,
    fontWeight: "800",
  },
  halfHourLabel: {
    fontSize: 10,
    fontWeight: "600",
    opacity: 0.7,
  },
  headerRow: {
    flexDirection: "row",
  },
  headerCell: {
    alignItems: "center",
    justifyContent: "center",
  },
  headerWeekday: {
    fontSize: 12,
    fontWeight: "800",
  },
  headerDay: {
    marginTop: 2,
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  headerDayText: {
    fontSize: 14,
    fontWeight: "900",
  },
  hourLine: {
    position: "absolute",
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
  },
  halfHourLine: {
    opacity: 0.45,
  },
  dayColumn: {
    position: "absolute",
    top: 0,
    bottom: 0,
    borderLeftWidth: StyleSheet.hairlineWidth,
  },
  nowLine: {
    position: "absolute",
    height: 2,
  },
});
