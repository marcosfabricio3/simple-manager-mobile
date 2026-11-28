import { RELOCK_AFTER_MS, shouldRelock } from "../relock";

describe("shouldRelock", () => {
  const start = 1_000_000;

  it("does not lock if the app never left the screen", () => {
    expect(shouldRelock(null, start + 999_999)).toBe(false);
  });

  it.each([[0], [2_000], [10_000], [RELOCK_AFTER_MS - 1]])(
    "does not lock after only %p ms away (share sheet, file picker, permission dialog)",
    (away) => {
      expect(shouldRelock(start, start + away)).toBe(false);
    },
  );

  it.each([[RELOCK_AFTER_MS], [RELOCK_AFTER_MS + 1], [10 * 60_000]])(
    "locks after %p ms away",
    (away) => {
      expect(shouldRelock(start, start + away)).toBe(true);
    },
  );

  it("can use a custom grace period", () => {
    expect(shouldRelock(start, start + 4_999, 5_000)).toBe(false);
    expect(shouldRelock(start, start + 5_000, 5_000)).toBe(true);
  });
});
