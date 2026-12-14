export type PromoKind = "percent" | "fixed";

export interface Promo {
  code: string;
  kind: PromoKind;
  /** percent: 1–90; fixed: UAH */
  value: number;
  /** minimum items subtotal in UAH, or null */
  min_order: number | null;
}

/**
 * What a promo takes off the items subtotal, in whole UAH. Delivery is never
 * discounted. Same rule as public.promo_discount() in the database, which is
 * what the order actually uses; this is the checkout preview.
 */
export function computeDiscount(subtotal: number, promo: Pick<Promo, "kind" | "value">): number {
  if (subtotal <= 0) return 0;
  if (promo.kind === "percent") return Math.floor((subtotal * promo.value) / 100);
  return Math.min(promo.value, subtotal);
}

/** Whether the subtotal reaches the code's minimum order. */
export function meetsMinOrder(subtotal: number, promo: Pick<Promo, "min_order">): boolean {
  return promo.min_order === null || subtotal >= promo.min_order;
}

/** "−10%" or "−500 UAH". */
export function formatPromoValue(promo: Pick<Promo, "kind" | "value">): string {
  return promo.kind === "percent"
    ? `−${promo.value}%`
    : `−${promo.value.toLocaleString("en-US")} UAH`;
}
