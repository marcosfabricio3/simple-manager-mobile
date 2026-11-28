import { MaterialIcons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from "react-native";

interface MonthYearPickerProps {
  visible: boolean;
  /** Month being shown, 1-12. */
  month: number;
  year: number;
  language: "es" | "en";
  colors: {
    text: string;
    subtext: string;
    primary: string;
    background: string;
  };
  onSelect: (year: number, month: number) => void;
  onClose: () => void;
}

const YEARS_PER_PAGE = 12;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(".", "");

/**
 * Month + year jump picker. Tap the year to switch to a year grid; the
 * arrows move one year (or one page of years) at a time.
 */
export function MonthYearPicker({
  visible,
  month,
  year,
  language,
  colors,
  onSelect,
  onClose,
}: MonthYearPickerProps) {
  const [draftYear, setDraftYear] = useState(year);
  const [choosingYear, setChoosingYear] = useState(false);

  // Start from the month on screen every time it opens.
  useEffect(() => {
    if (visible) {
      setDraftYear(year);
      setChoosingYear(false);
    }
  }, [visible, year]);

  const locale = language === "es" ? "es-ES" : "en-US";
  const monthLabels = Array.from({ length: 12 }, (_, i) =>
    capitalize(new Date(2000, i, 1).toLocaleDateString(locale, { month: "short" })),
  );

  const pageStart = draftYear - Math.floor(YEARS_PER_PAGE / 2) + 1;
  const years = Array.from({ length: YEARS_PER_PAGE }, (_, i) => pageStart + i);

  const step = choosingYear ? YEARS_PER_PAGE : 1;
  const today = new Date();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        {/* Inner Pressable swallows taps so the card doesn't close itself */}
        <Pressable style={[styles.card, { backgroundColor: colors.background }]}>
          <View style={styles.yearRow}>
            <TouchableOpacity
              onPress={() => setDraftYear((y) => y - step)}
              accessibilityRole="button"
              style={styles.arrow}
            >
              <MaterialIcons name="chevron-left" size={28} color={colors.primary} />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setChoosingYear((v) => !v)}
              accessibilityRole="button"
              style={styles.yearButton}
            >
              <Text style={[styles.yearText, { color: colors.text }]}>
                {choosingYear ? `${years[0]} – ${years[years.length - 1]}` : draftYear}
              </Text>
              <MaterialIcons
                name={choosingYear ? "arrow-drop-up" : "arrow-drop-down"}
                size={24}
                color={colors.primary}
              />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setDraftYear((y) => y + step)}
              accessibilityRole="button"
              style={styles.arrow}
            >
              <MaterialIcons name="chevron-right" size={28} color={colors.primary} />
            </TouchableOpacity>
          </View>

          <View style={styles.grid}>
            {choosingYear
              ? years.map((y) => {
                  const isCurrent = y === year;
                  const isThisYear = y === today.getFullYear();
                  return (
                    <View key={y} style={styles.cellSlot}>
                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() => {
                        setDraftYear(y);
                        setChoosingYear(false);
                      }}
                      style={[
                        styles.cell,
                        isCurrent && { backgroundColor: colors.primary },
                      ]}
                    >
                      <Text
                        style={[
                          styles.cellText,
                          { color: isCurrent ? "white" : isThisYear ? colors.primary : colors.text },
                          !isCurrent && isThisYear && { textDecorationLine: "underline", textDecorationColor: colors.primary },
                        ]}
                      >
                        {y}
                      </Text>
                    </TouchableOpacity>
                    </View>
                  );
                })
              : monthLabels.map((label, i) => {
                  const isShown = draftYear === year && i + 1 === month;
                  const isThisMonth =
                    draftYear === today.getFullYear() && i === today.getMonth();
                  return (
                    <View key={label + i} style={styles.cellSlot}>
                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() => onSelect(draftYear, i + 1)}
                      style={[
                        styles.cell,
                        isShown && { backgroundColor: colors.primary },
                      ]}
                    >
                      <Text
                        style={[
                          styles.cellText,
                          { color: isShown ? "white" : isThisMonth ? colors.primary : colors.text },
                          !isShown && isThisMonth && { textDecorationLine: "underline", textDecorationColor: colors.primary },
                        ]}
                      >
                        {label}
                      </Text>
                    </TouchableOpacity>
                    </View>
                  );
                })}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    padding: 24,
  },
  card: {
    borderRadius: 24,
    padding: 16,
  },
  yearRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  arrow: {
    padding: 6,
  },
  yearButton: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  yearText: {
    fontSize: 22,
    fontWeight: "900",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  // Fixed-size slot: 4 per row, always the same height on every platform.
  cellSlot: {
    width: "25%",
    height: 56,
    padding: 3,
  },
  cell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
  },
  cellText: {
    fontSize: 16,
    fontWeight: "800",
  },
});
