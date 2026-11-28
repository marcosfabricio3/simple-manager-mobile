import { localDateKey, localDayRange } from "../dateKey";

describe("dateKey", () => {
  it("returns the LOCAL day of a UTC timestamp, not the UTC day", () => {
    // Build the moment from local parts so the test passes in any time zone:
    // 22:30 local on Nov 27 may already be Nov 28 in UTC.
    const lateEvening = new Date(2026, 10, 27, 22, 30, 0);
    expect(localDateKey(lateEvening.toISOString())).toBe("2026-11-27");
  });

  it("accepts a Date too", () => {
    expect(localDateKey(new Date(2026, 0, 5, 0, 5))).toBe("2026-01-05");
  });

  it("builds the local day range [midnight, next midnight)", () => {
    const { start, end } = localDayRange(new Date(2026, 10, 27, 15, 45, 12));
    expect(start).toEqual(new Date(2026, 10, 27, 0, 0, 0, 0));
    expect(end).toEqual(new Date(2026, 10, 28, 0, 0, 0, 0));
  });

  it("handles month ends", () => {
    const { end } = localDayRange(new Date(2026, 11, 31, 10));
    expect(end).toEqual(new Date(2027, 0, 1, 0, 0, 0, 0));
  });
});
