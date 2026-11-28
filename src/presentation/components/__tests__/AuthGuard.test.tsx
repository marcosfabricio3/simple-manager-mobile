/**
 * AuthGuard: what matters is that the app is NEVER unmounted by the lock
 * (that threw away whatever the user was typing), and that the lock only comes
 * back after a real absence, not after a share sheet or a file picker.
 */
import { useSettingsStore } from "@/src/application/state/useSettingsStore";
import { translations } from "@/src/presentation/translations/translations";
import * as LocalAuthentication from "expo-local-authentication";
import React, { useEffect } from "react";
import { AppState, Text } from "react-native";
import { act, create } from "react-test-renderer";
import { AuthGuard } from "../AuthGuard";

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock("expo-local-authentication", () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC: 2 },
  getEnrolledLevelAsync: jest.fn(),
  authenticateAsync: jest.fn(),
}));
jest.mock("expo-router", () => ({
  router: { replace: jest.fn() },
  useRootNavigationState: () => ({ key: "root" }),
}));
jest.mock("@/components/ui/icon-symbol", () => ({ IconSymbol: () => null }));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const t = translations.es;
const getLevel = LocalAuthentication.getEnrolledLevelAsync as jest.Mock;
const authenticate = LocalAuthentication.authenticateAsync as jest.Mock;

let mounts = 0;
let unmounts = 0;
function Page() {
  useEffect(() => {
    mounts++;
    return () => {
      unmounts++;
    };
  }, []);
  return <Text>my appointments</Text>;
}

describe("AuthGuard", () => {
  let appState: (state: string) => void;
  let now: number;
  let tree: any;

  const texts = () =>
    tree.root.findAllByType(Text).map((n: any) => String(n.props.children));
  const lockIsShown = () => texts().includes(t.auth.title);
  const contentIsMounted = () => texts().includes("my appointments");
  const settle = async () => {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
  };
  const mountGuard = async () => {
    await act(async () => {
      tree = create(
        <AuthGuard>
          <Page />
        </AuthGuard>,
      );
    });
    await settle();
  };
  const goAway = async (ms: number) => {
    await act(async () => appState("background"));
    now += ms;
    await act(async () => appState("active"));
    await settle();
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mounts = 0;
    unmounts = 0;
    now = 1_000_000;
    jest.spyOn(Date, "now").mockImplementation(() => now);
    jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, handler: any) => {
      appState = handler;
      return { remove: jest.fn() };
    }) as any);
    useSettingsStore.setState({ biometricLockEnabled: true, hasSeenOnboarding: true, language: "es", darkMode: false });
    getLevel.mockResolvedValue(2);
    authenticate.mockResolvedValue({ success: true });
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await act(async () => tree?.unmount());
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("shows the app once the user is verified", async () => {
    await mountGuard();

    expect(authenticate).toHaveBeenCalledTimes(1);
    expect(contentIsMounted()).toBe(true);
    expect(lockIsShown()).toBe(false);
  });

  it("keeps the app mounted underneath the lock when verification fails", async () => {
    authenticate.mockResolvedValue({ success: false });

    await mountGuard();

    expect(lockIsShown()).toBe(true);
    expect(contentIsMounted()).toBe(true); // drawn on top, not instead of
    expect(mounts).toBe(1);
    expect(unmounts).toBe(0);
  });

  it("hides the app from screen readers while locked", async () => {
    authenticate.mockResolvedValue({ success: false });

    await mountGuard();

    const hidden = tree.root.findAll(
      (n: any) => n.props.importantForAccessibility === "no-hide-descendants",
    );
    expect(hidden.length).toBeGreaterThan(0);
  });

  it("does not lock again after a short trip (share sheet, file picker)", async () => {
    await mountGuard();

    await goAway(8_000);

    expect(authenticate).toHaveBeenCalledTimes(1);
    expect(lockIsShown()).toBe(false);
    expect(mounts).toBe(1);
    expect(unmounts).toBe(0);
  });

  it("locks again after a long absence, WITHOUT unmounting the app", async () => {
    await mountGuard();
    authenticate.mockResolvedValue({ success: false });

    await goAway(120_000);

    expect(authenticate).toHaveBeenCalledTimes(2);
    expect(lockIsShown()).toBe(true);
    expect(contentIsMounted()).toBe(true);
    expect(mounts).toBe(1); // the form the user was filling is still there
    expect(unmounts).toBe(0);
  });

  it("unlocks again when the user verifies after a long absence", async () => {
    await mountGuard();
    authenticate.mockResolvedValueOnce({ success: false }).mockResolvedValue({ success: true });

    await goAway(120_000);
    expect(lockIsShown()).toBe(true);

    await act(async () => {
      tree.root.findAll((n: any) => typeof n.props.onPress === "function")[0].props.onPress();
    });
    await settle();

    expect(lockIsShown()).toBe(false);
    expect(mounts).toBe(1);
  });

  it("ignores the in-between 'inactive' state (e.g. the system dialog itself)", async () => {
    await mountGuard();

    await act(async () => appState("inactive"));
    now += 3_000;
    await act(async () => appState("active"));
    await settle();

    expect(authenticate).toHaveBeenCalledTimes(1);
    expect(lockIsShown()).toBe(false);
  });

  it("does not ask for anything when the lock is turned off", async () => {
    useSettingsStore.setState({ biometricLockEnabled: false });

    await mountGuard();

    expect(authenticate).not.toHaveBeenCalled();
    expect(contentIsMounted()).toBe(true);
    expect(lockIsShown()).toBe(false);
  });

  it("lets the user in when the phone has no screen lock at all", async () => {
    getLevel.mockResolvedValue(0);

    await mountGuard();

    expect(authenticate).not.toHaveBeenCalled();
    expect(contentIsMounted()).toBe(true);
    expect(lockIsShown()).toBe(false);
  });
});
