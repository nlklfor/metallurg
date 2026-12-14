import { describe, expect, it } from "vitest";
import { computeDiscount, formatPromoValue, meetsMinOrder } from "../promo";

describe("computeDiscount", () => {
  it("takes a percentage off, rounded down to whole UAH", () => {
    expect(computeDiscount(8000, { kind: "percent", value: 10 })).toBe(800);
    expect(computeDiscount(4299, { kind: "percent", value: 15 })).toBe(644); // 644.85
  });
  it("takes a fixed amount off, never more than the subtotal", () => {
    expect(computeDiscount(4000, { kind: "fixed", value: 500 })).toBe(500);
    expect(computeDiscount(300, { kind: "fixed", value: 500 })).toBe(300);
  });
  it("is zero for an empty subtotal", () => {
    expect(computeDiscount(0, { kind: "percent", value: 10 })).toBe(0);
    expect(computeDiscount(0, { kind: "fixed", value: 500 })).toBe(0);
  });
});

describe("meetsMinOrder", () => {
  it("passes without a minimum", () => {
    expect(meetsMinOrder(1, { min_order: null })).toBe(true);
  });
  it("compares the items subtotal with the minimum", () => {
    expect(meetsMinOrder(4999, { min_order: 5000 })).toBe(false);
    expect(meetsMinOrder(5000, { min_order: 5000 })).toBe(true);
  });
});

describe("formatPromoValue", () => {
  it("shows percent and fixed codes", () => {
    expect(formatPromoValue({ kind: "percent", value: 10 })).toBe("−10%");
    expect(formatPromoValue({ kind: "fixed", value: 1500 })).toBe("−1,500 UAH");
  });
});
