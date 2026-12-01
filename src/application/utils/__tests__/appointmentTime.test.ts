import { appointmentEnd, isStillPending } from "../appointmentTime";

const appt = (status: string, startIso: string, durationMinutes = 60) => ({
  status,
  date: startIso,
  durationMinutes,
});
const NOW = new Date("2026-12-01T12:00:00.000Z");

describe("appointmentEnd", () => {
  it("adds the duration to the start", () => {
    expect(appointmentEnd(appt("pending", "2026-12-01T10:00:00.000Z", 90)).toISOString()).toBe(
      "2026-12-01T11:30:00.000Z",
    );
  });
});

describe("isStillPending", () => {
  it("is pending when it has not started", () => {
    expect(isStillPending(appt("pending", "2026-12-01T15:00:00.000Z"), NOW)).toBe(true);
  });

  it("is pending while it is in progress", () => {
    expect(isStillPending(appt("pending", "2026-12-01T11:30:00.000Z"), NOW)).toBe(true);
  });

  it("is not pending once its end time has passed", () => {
    expect(isStillPending(appt("pending", "2026-12-01T09:00:00.000Z"), NOW)).toBe(false);
  });

  it("is not pending when cancelled or completed, even in the future", () => {
    expect(isStillPending(appt("cancelled", "2026-12-01T15:00:00.000Z"), NOW)).toBe(false);
    expect(isStillPending(appt("completed", "2026-12-01T15:00:00.000Z"), NOW)).toBe(false);
  });
});
