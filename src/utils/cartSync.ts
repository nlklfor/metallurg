import type { CartItem, ProductType } from "@/interfaces";
import { getMaxQuantity } from "@/utils/stock";

// The loadout lives in localStorage, so it keeps a copy of each product as it
// was when it was added. reconcileCart() brings it in line with the products
// table: deleted, archived, still-classified or sold-out sizes leave the
// loadout; the rest take the current name, price, photos and stock, and
// quantities are capped at what's left. create-order re-checks all of it.

export interface RemovedLine {
  id: string;
  name: string;
  selectedSize: string | number;
}

export interface Reconciled {
  items: CartItem[];
  removed: RemovedLine[];
  changed: boolean;
}

/**
 * `checkedIds`: the ids that were looked up. Lines for other ids (added while
 * the lookup ran) are kept as they are.
 */
export function reconcileCart(
  items: CartItem[],
  fresh: ProductType[],
  now: number = Date.now(),
  checkedIds?: ReadonlySet<string>
): Reconciled {
  const byId = new Map(fresh.map((p) => [p.id, p]));
  const kept: CartItem[] = [];
  const removed: RemovedLine[] = [];
  let changed = false;

  for (const item of items) {
    if (checkedIds && !checkedIds.has(item.id)) {
      kept.push(item);
      continue;
    }
    const p = byId.get(item.id);
    const max = p ? getMaxQuantity(p, item.selectedSize) : 0;
    const gone =
      !p ||
      p.stock_status === "out_of_stock" ||
      (!!p.drop_at && Date.parse(p.drop_at) > now) ||
      max <= 0;
    if (gone) {
      removed.push({ id: item.id, name: p?.name ?? item.name, selectedSize: item.selectedSize });
      changed = true;
      continue;
    }
    const qty = Math.min(Math.max(1, item.cart_quantity ?? 1), max);
    const next: CartItem = { ...p, selectedSize: item.selectedSize, cart_quantity: qty };
    if (
      qty !== item.cart_quantity ||
      p.price !== item.price ||
      p.stock_status !== item.stock_status ||
      p.name !== item.name ||
      JSON.stringify(p.size_stock ?? null) !== JSON.stringify(item.size_stock ?? null) ||
      p.quantity !== item.quantity ||
      JSON.stringify(p.image_url) !== JSON.stringify(item.image_url)
    ) {
      changed = true;
    }
    kept.push(next);
  }
  return { items: changed ? kept : items, removed, changed };
}
