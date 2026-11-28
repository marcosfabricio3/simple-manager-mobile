import { addDays, format, startOfWeek } from "date-fns";
import { memo, useMemo } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

interface WeekStripProps {
  /** Selected day, "yyyy-MM-dd". The strip shows the Monday-based week containing it. */
  selectedDate: string;
  /** Number of appointments per day, keyed by "yyyy-MM-dd". */
  countsByDate: Record<string, number>;
  language: "es" | "en";
  colors: {
    text: string;
    subtext: string;
    primary: string;
    secondary: string;
    secondaryBackground: string;
  };
  onSelectDate: (date: string) => void;
}

const WEEKDAYS = {
  es: ["L", "M", "X", "J", "V", "S", "D"],
  en: ["M", "T", "W", "T", "F", "S", "S"],
};

function WeekStripComponent({
  selectedDate,
  countsByDate,
  language,
  colors,
  onSelectDate,
}: WeekStripProps) {
  const todayKey = format(new Date(), "yyyy-MM-dd");

  const days = useMemo(() => {
    const monday = startOfWeek(new Date(selectedDate + "T12:00:00"), {
      weekStartsOn: 1,
    });
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  }, [selectedDate]);

  return (
    <View style={styles.row}>
      {days.map((day, i) => {
        const key = format(day, "yyyy-MM-dd");
        const isSelected = key === selectedDate;
        const isToday = key === todayKey;
        const count = countsByDate[key] ?? 0;

        return (
          <TouchableOpacity
            key={key}
            activeOpacity={0.7}
            onPress={() => onSelectDate(key)}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            accessibilityLabel={`${format(day, "yyyy-MM-dd")}, ${count}`}
            style={[
              styles.cell,
              { backgroundColor: isSelected ? colors.primary : colors.secondaryBackground },
              isToday && !isSelected && { borderColor: colors.primary, borderWidth: 1.5 },
            ]}
          >
            <Text
              style={[
                styles.weekday,
                { color: isSelected ? "white" : colors.subtext },
              ]}
            >
              {WEEKDAYS[language][i]}
            </Text>
            <Text
              style={[
                styles.dayNumber,
                { color: isSelected ? "white" : colors.text },
              ]}
            >
              {format(day, "d")}
            </Text>
            <View style={styles.badgeSlot}>
              {count > 0 && (
                <View
                  style={[
                    styles.badge,
                    { backgroundColor: isSelected ? "white" : colors.secondary },
                  ]}
                >
                  <Text
                    style={[
                      styles.badgeText,
                      { color: isSelected ? colors.primary : "white" },
                    ]}
                  >
                    {count}
                  </Text>
                </View>
              )}
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export const WeekStrip = memo(WeekStripComponent);

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    paddingHorizontal: 12,
    paddingBottom: 10,
    gap: 6,
  },
  cell: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 8,
    borderRadius: 14,
  },
  weekday: {
    fontSize: 11,
    fontWeight: "800",
  },
  dayNumber: {
    fontSize: 17,
    fontWeight: "900",
    marginTop: 2,
  },
  badgeSlot: {
    height: 16,
    marginTop: 4,
    justifyContent: "center",
  },
  badge: {
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    fontSize: 10,
    fontWeight: "900",
  },
});
