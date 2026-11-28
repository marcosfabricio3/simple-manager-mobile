import { formatMoney, parseOptionalPrice, parsePrice } from "../price";

describe("parsePrice", () => {
  it.each([
    ["1500", 1500],
    ["0", 0],
    ["12,5", 12.5], // Spanish decimal comma: parseFloat gave 12
    ["12,50", 12.5],
    ["12.50", 12.5],
    ["12.5", 12.5],
    ["99,99", 99.99],
    ["0,5", 0.5],
    ["0.5", 0.5],
    [",5", 0.5],
    ["12,", 12],
    ["1.234,50", 1234.5],
    ["1,234.50", 1234.5],
    ["1.234.567", 1234567],
    ["1.500", 1500], // 3 digits after one mark = thousands
    ["1,500", 1500],
    ["12.500", 12500],
    ["  25  ", 25],
    ["$ 25,5", 25.5],
    ["1 234,50", 1234.5],
  ])("reads %p as %p", (text, expected) => {
    expect(parsePrice(text)).toBe(expected);
  });

  it.each([
    [""],
    ["   "],
    ["abc"],
    ["12abc"],
    ["-5"],
    ["+5"],
    ["1e3"],
    ["12,345,67"], // two commas, no thousands pattern
    ["0,125"], // 3 decimals
    ["12.3456"], // 4 decimals
    ["1.2.3,4.5"],
    ["NaN"],
    ["Infinity"],
    ["12,5,"],
  ])("rejects %p", (text) => {
    expect(parsePrice(text)).toBeNull();
  });

  it("never returns NaN or a negative number", () => {
    for (const text of ["", "x", "-1", "1e9", "..", ",,", "0,125"]) {
      const value = parsePrice(text);
      expect(value === null || (Number.isFinite(value) && value >= 0)).toBe(true);
    }
  });
});

describe("parseOptionalPrice", () => {
  it("treats empty input as no custom price", () => {
    expect(parseOptionalPrice(undefined, "bad")).toBeNull();
    expect(parseOptionalPrice("", "bad")).toBeNull();
    expect(parseOptionalPrice("   ", "bad")).toBeNull();
  });

  it("returns the price when valid", () => {
    expect(parseOptionalPrice("12,5", "bad")).toBe(12.5);
    expect(parseOptionalPrice("0", "bad")).toBe(0);
  });

  it("throws the given message instead of saving a wrong amount", () => {
    expect(() => parseOptionalPrice("abc", "El precio debe ser un número")).toThrow(
      "El precio debe ser un número",
    );
  });
});

describe("formatMoney", () => {
  it.each([
    [12, "12"],
    [0, "0"],
    [12.5, "12.50"],
    [12.345, "12.35"],
    [0.1 + 0.2, "0.30"], // floating point noise is not shown
    [1234.5, "1234.50"],
  ])("shows %p as %p", (value, expected) => {
    expect(formatMoney(value)).toBe(expected);
  });
});
