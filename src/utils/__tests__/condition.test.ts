import { describe, expect, it } from "vitest";
import { conditionTag, formatCondition, isPreOwned, parseWearNotes } from "../condition";

describe("formatCondition", () => {
  it("formats each grade", () => {
    expect(formatCondition("DS")).toBe("DS / DEADSTOCK");
    expect(formatCondition("DS", 7)).toBe("DS / DEADSTOCK");
    expect(formatCondition("VNDS")).toBe("VNDS / WORN 1–2×");
    expect(formatCondition("VNDS", 9)).toBe("VNDS / 9/10");
    expect(formatCondition("USED", 8)).toBe("USED / 8/10");
    expect(formatCondition("USED")).toBe("USED");
  });

  it("ignores unknown values and bad grades", () => {
    expect(formatCondition("New with box")).toBeUndefined();
    expect(formatCondition(null)).toBeUndefined();
    expect(formatCondition("USED", 14)).toBe("USED");
  });
});

describe("pre-owned helpers", () => {
  it("knows which grades are pre-owned", () => {
    expect(isPreOwned("VNDS")).toBe(true);
    expect(isPreOwned("USED")).toBe(true);
    expect(isPreOwned("DS")).toBe(false);
    expect(isPreOwned(null)).toBe(false);
  });

  it("builds the card tag", () => {
    expect(conditionTag("USED", 8)).toBe("USED 8/10");
    expect(conditionTag("VNDS", 9)).toBe("VNDS 9/10");
    expect(conditionTag("VNDS")).toBe("VNDS");
    expect(conditionTag("USED", 0)).toBe("USED");
    expect(conditionTag("DS", 10)).toBeUndefined();
    expect(conditionTag(undefined)).toBeUndefined();
  });

  it("parses wear notes and drops bad ones", () => {
    const real = ["https://x/real/1.webp", "https://x/real/2.webp"];
    expect(
      parseWearNotes(
        [
          { text: " Light creasing / toe box ", photo: real[1] },
          { text: "No original box" },
          { text: "Sole yellowing", photo: "https://x/removed.webp" },
          { text: "" },
          { photo: real[0] },
          "junk",
          null,
        ],
        real
      )
    ).toEqual([
      { text: "Light creasing / toe box", photo: real[1] },
      { text: "No original box" },
      { text: "Sole yellowing" },
    ]);
    expect(parseWearNotes(null)).toEqual([]);
    expect(parseWearNotes({ text: "x" })).toEqual([]);
  });
});
