import { minutesOfDay, packDayEvents } from "../weekLayout";

const ev = (id: string, start: string, end: string) => ({
  id,
  start: `2026-11-24 ${start}:00`,
  end: `2026-11-24 ${end}:00`,
});

describe("weekLayout", () => {
  it("parses minutes since midnight", () => {
    expect(minutesOfDay("2026-11-24 09:30:00")).toBe(570);
  });

  it("gives a single lane to non-overlapping events", () => {
    const packed = packDayEvents([ev("a", "09:00", "10:00"), ev("b", "10:00", "11:00")]);
    expect(packed.map((p) => [p.event.id, p.lane, p.lanes])).toEqual([
      ["a", 0, 1],
      ["b", 0, 1],
    ]);
  });

  it("puts overlapping events side by side", () => {
    const packed = packDayEvents([ev("a", "09:00", "11:00"), ev("b", "10:00", "12:00")]);
    expect(packed.map((p) => [p.event.id, p.lane, p.lanes])).toEqual([
      ["a", 0, 2],
      ["b", 1, 2],
    ]);
  });

  it("reuses a free lane inside the same overlap group", () => {
    const packed = packDayEvents([
      ev("a", "09:00", "12:00"),
      ev("b", "09:30", "10:00"),
      ev("c", "10:00", "11:00"),
    ]);
    const byId = Object.fromEntries(packed.map((p) => [p.event.id, p]));
    expect(byId.a.lane).toBe(0);
    expect(byId.b.lane).toBe(1);
    expect(byId.c.lane).toBe(1);
    expect(packed.every((p) => p.lanes === 2)).toBe(true);
  });

  it("does not widen later, separate events", () => {
    const packed = packDayEvents([
      ev("a", "09:00", "10:00"),
      ev("b", "09:30", "10:30"),
      ev("c", "14:00", "15:00"),
    ]);
    expect(packed.find((p) => p.event.id === "c")).toMatchObject({ lane: 0, lanes: 1 });
  });

  it("caps events that cross midnight at 24:00", () => {
    const packed = packDayEvents([
      { id: "n", start: "2026-11-24 23:00:00", end: "2026-11-25 01:00:00" },
    ]);
    expect(packed[0].endMin).toBe(1440);
  });
});
