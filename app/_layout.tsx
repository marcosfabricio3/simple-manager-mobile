import "react-native-get-random-values";
import { ToastProvider } from "@/components/context/ToastContext";
import { Colors } from "@/constants/theme";
import { useSettingsStore } from "@/src/application/state/useSettingsStore";
import { AuthGuard } from "@/src/presentation/components/AuthGuard";
import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
} from "@react-navigation/native";
import { Stack } from "expo-router";
import * as SystemUI from "expo-system-ui";
import { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AppointmentService } from "@/src/application/services/AppointmentService";
import { initDatabase } from "@/src/infrastructure/database/initDatabase";
import { ExpoNotificationService } from "@/src/infrastructure/services/ExpoNotificationService";

// Initialize the database on app load
initDatabase();

// Setup Notification Handler
new ExpoNotificationService();

import * as SplashScreen from "expo-splash-screen";

// Keep the splash screen visible while we fetch resources
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { darkMode } = useSettingsStore();
  const colors = Colors[darkMode ? "dark" : "light"];

  // Phones cap how many reminders an app can hold, so long series only get
  // their nearest ones; bring back the next pending ones on every start.
  useEffect(() => {
    new AppointmentService()
      .refreshReminders()
      .catch((error) => console.error("[RootLayout] refreshReminders failed:", error));
  }, []);

  useEffect(() => {
    SplashScreen.hideAsync();
  }, []);

  // Sync the Android system navigation bar color with the app theme.
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.card);
  }, [colors.card]);

  return (
    <SafeAreaProvider>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <ThemeProvider value={darkMode ? DarkTheme : DefaultTheme}>
          <ToastProvider>
            <AuthGuard>
              <Stack screenOptions={{ headerShown: false }}>
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen
                  name="onboarding"
                  options={{ headerShown: false }}
                />
              </Stack>
            </AuthGuard>
          </ToastProvider>
        </ThemeProvider>
      </GestureHandlerRootView>
    </SafeAreaProvider>
  );
}
