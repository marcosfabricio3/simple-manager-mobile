import { LEGACY_NO_PHONE, realPhone } from "../phone";

describe("realPhone", () => {
  it("keeps a real phone", () => {
    expect(realPhone("+54 11 5555-5555")).toBe("+54 11 5555-5555");
  });
  it("treats empty, missing and the old placeholder as no phone", () => {
    expect(realPhone("")).toBe("");
    expect(realPhone(undefined)).toBe("");
    expect(realPhone(null)).toBe("");
    expect(realPhone(LEGACY_NO_PHONE)).toBe("");
  });
});
