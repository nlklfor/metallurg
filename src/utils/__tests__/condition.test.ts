import { describe, expect, it } from "vitest";
import { formatCondition } from "../condition";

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
