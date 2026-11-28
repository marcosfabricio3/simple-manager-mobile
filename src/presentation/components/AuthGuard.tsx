import { IconSymbol } from "@/components/ui/icon-symbol";
import { Colors } from "@/constants/theme";
import { useSettingsStore } from "@/src/application/state/useSettingsStore";
import { shouldRelock } from "@/src/presentation/utils/relock";
import { useI18n } from "@/src/presentation/translations/useI18n";
import * as LocalAuthentication from "expo-local-authentication";
import { router, useRootNavigationState } from "expo-router";
import React, { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  AppState,
  AppStateStatus,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

interface AuthGuardProps {
  children: ReactNode;
}

export const AuthGuard: React.FC<AuthGuardProps> = ({ children }) => {
  const { biometricLockEnabled, hasSeenOnboarding, darkMode } = useSettingsStore();
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isChecking, setIsChecking] = useState(true);
  const { t } = useI18n();

  const theme = darkMode ? "dark" : "light";
  const colors = Colors[theme];

  const isAuthenticating = useRef(false);
  // When the app went out of sight; null while it is in front.
  const leftAt = useRef<number | null>(null);

  // Navigation state needed before we can redirect
  const navState = useRootNavigationState();
  const navReady = !!navState?.key;

  const authenticate = useCallback(async (isAuto = false) => {
    if (isAuthenticating.current) return;

    try {
      isAuthenticating.current = true;

      // Determine security level: 0 (None), 1 (PIN/Pattern/Pass), 2 (Biometric)
      const enrolledLevel = await LocalAuthentication.getEnrolledLevelAsync();

      if (enrolledLevel === LocalAuthentication.SecurityLevel.NONE) {
        setIsAuthenticated(true);
        setIsChecking(false);
        return;
      }

      // Small delay for automatic trigger to ensure OS is ready
      if (isAuto) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }

      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: t.auth.prompt,
        fallbackLabel: "PIN",
        disableDeviceFallback: false,
      });

      setIsAuthenticated(result.success);
    } catch (error) {
      console.error("Auth error", error);
      if (!isAuto) {
        Alert.alert(t.common.error, t.common.error === "Error" ? "No se pudo autenticar" : "Authentication failed");
      }
    } finally {
      isAuthenticating.current = false;
      setIsChecking(false);
    }
  }, [t.auth.prompt, t.common.error]);

  // Biometric check on mount, and again after a long time away
  useEffect(() => {
    if (!biometricLockEnabled) {
      setIsAuthenticated(true);
      setIsChecking(false);
      return;
    }

    authenticate();

    const subscription = AppState.addEventListener(
      "change",
      (nextAppState: AppStateStatus) => {
        if (nextAppState === "active") {
          const mustLock = shouldRelock(leftAt.current, Date.now());
          leftAt.current = null;
          if (mustLock) {
            setIsAuthenticated(false);
            authenticate(true);
          }
        } else if (leftAt.current === null) {
          leftAt.current = Date.now();
        }
      },
    );

    return () => subscription.remove();
  }, [biometricLockEnabled, authenticate]);

  // Onboarding redirect — runs once navigation is ready
  useEffect(() => {
    if (!navReady || isChecking || !isAuthenticated) return;

    if (!hasSeenOnboarding) {
      router.replace("/onboarding");
    }
  }, [navReady, isChecking, isAuthenticated, hasSeenOnboarding]);

  const locked = biometricLockEnabled && !isAuthenticated;

  // The app stays mounted even while locked. Taking it away and putting it
  // back would throw away whatever the user was typing. The lock screen is
  // drawn on top instead, and hidden from screen readers underneath.
  return (
    <View style={styles.root}>
      <View
        style={styles.root}
        accessibilityElementsHidden={locked}
        importantForAccessibility={locked ? "no-hide-descendants" : "auto"}
      >
        {children}
      </View>

      {locked && (
        <View style={[styles.lock, { backgroundColor: colors.background }]}>
          {isChecking ? (
            <Text style={[styles.text, { color: colors.subtext }]}>
              {t.common.loading}
            </Text>
          ) : (
            <>
              <IconSymbol name="lock.fill" size={64} color={colors.primary} />
              <Text style={[styles.title, { color: colors.text }]}>
                {t.auth.title}
              </Text>
              <Text style={[styles.subtitle, { color: colors.subtext }]}>
                {t.auth.subtitle}
              </Text>
              <TouchableOpacity
                style={[styles.button, { backgroundColor: colors.primary }]}
                activeOpacity={0.8}
                onPress={() => authenticate(false)}
              >
                <Text style={styles.buttonText}>{t.auth.button}</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  lock: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "center",
    alignItems: "center",
    padding: 32,
  },
  title: {
    fontSize: 24,
    fontWeight: "800",
    marginTop: 20,
    textAlign: "center",
  },
  subtitle: {
    fontSize: 16,
    textAlign: "center",
    marginTop: 10,
    marginBottom: 30,
    lineHeight: 22,
  },
  text: {
    marginTop: 10,
    fontSize: 16,
  },
  button: {
    paddingHorizontal: 32,
    paddingVertical: 14,
    borderRadius: 12,
    minWidth: 160,
    alignItems: "center",
  },
  buttonText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "700",
  },
});
