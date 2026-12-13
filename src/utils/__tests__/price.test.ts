import { describe, expect, it } from "vitest";
import { formatUAH } from "../price";

describe("formatUAH", () => {
  it("groups thousands with a comma whatever the browser language", () => {
    expect(formatUAH(4299)).toBe("4,299 UAH");
    expect(formatUAH(12999)).toBe("12,999 UAH");
  });
  it("handles small and zero amounts", () => {
    expect(formatUAH(0)).toBe("0 UAH");
    expect(formatUAH(110)).toBe("110 UAH");
  });
  it("rounds to whole hryvnias", () => {
    expect(formatUAH(4299.6)).toBe("4,300 UAH");
  });
});
