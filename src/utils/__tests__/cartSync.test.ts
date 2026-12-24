import { describe, expect, it } from "vitest";
import type { CartItem, ProductType } from "@/interfaces";
import { reconcileCart } from "@/utils/cartSync";

const product = (over: Partial<ProductType> = {}): ProductType => ({
  id: "p1",
  name: "Catlin 1",
  slug: "catlin-1",
  price: 4200,
  sizes: ["43", "44"],
  size_stock: { "43": 1, "44": 2 },
  quantity: 3,
  image_url: ["a.jpg"],
  is_new: false,
  stock_status: "in_stock",
  ...over,
});
const line = (p: ProductType, size: string, qty = 1): CartItem => ({
  ...p,
  selectedSize: size,
  cart_quantity: qty,
});

describe("reconcileCart", () => {
  it("leaves an up-to-date loadout untouched", () => {
    const items = [line(product(), "44")];
    const r = reconcileCart(items, [product()]);
    expect(r.changed).toBe(false);
    expect(r.items).toBe(items);
    expect(r.removed).toEqual([]);
  });

  it("removes deleted products", () => {
    const r = reconcileCart([line(product({ id: "gone", name: "Mind 001" }), "45")], []);
    expect(r.items).toEqual([]);
    expect(r.removed).toEqual([{ id: "gone", name: "Mind 001", selectedSize: "45" }]);
  });

  it("removes archived products and sold-out sizes", () => {
    const items = [line(product(), "43"), line(product(), "44")];
    const r = reconcileCart(items, [product({ size_stock: { "43": 0, "44": 1 } })]);
    expect(r.items.map((i) => i.selectedSize)).toEqual(["44"]);
    expect(r.removed.map((x) => x.selectedSize)).toEqual(["43"]);
    expect(reconcileCart(items, [product({ stock_status: "out_of_stock" })]).items).toEqual([]);
  });

  it("removes items whose drop hasn't opened", () => {
    const r = reconcileCart(
      [line(product(), "44")],
      [product({ drop_at: "2027-01-01T00:00:00Z" })],
      Date.parse("2026-12-22T00:00:00Z")
    );
    expect(r.items).toEqual([]);
  });

  it("takes the current price and caps the quantity", () => {
    const r = reconcileCart(
      [line(product(), "44", 2)],
      [product({ price: 3900, size_stock: { "43": 1, "44": 1 } })]
    );
    expect(r.changed).toBe(true);
    expect(r.items[0]).toMatchObject({ price: 3900, cart_quantity: 1, selectedSize: "44" });
  });

  it("keeps lines that weren't looked up", () => {
    const later = line(product({ id: "p2" }), "44");
    const r = reconcileCart([line(product(), "44"), later], [], Date.now(), new Set(["p1"]));
    expect(r.items).toEqual([later]);
    expect(r.removed.map((x) => x.id)).toEqual(["p1"]);
  });

  it("keeps one-size items by overall quantity", () => {
    const p = product({ size_stock: {}, sizes: [], quantity: 1 });
    expect(reconcileCart([line(p, "ONE_SIZE")], [p]).items).toHaveLength(1);
    expect(reconcileCart([line(p, "ONE_SIZE")], [{ ...p, quantity: 0 }]).items).toEqual([]);
  });
});
