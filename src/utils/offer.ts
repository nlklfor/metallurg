import type { CartItem } from "@/interfaces";

// MAKE_OFFER helpers. The server decides everything (offer edge function,
// accept_offer(), create_order()); these only shape the form and the checkout.

export const OFFER_STEP = 50; // UAH
export const DEFAULT_OFFER_MAX_DISCOUNT = 500; // UAH

/**
 * Amounts a customer can offer, lowest first: price − maxDiscount … price − 50,
 * every 50 UAH, never below 50. Same rule as the offer edge function.
 */
export function offerSteps(price: number, maxDiscount = DEFAULT_OFFER_MAX_DISCOUNT): number[] {
  const steps: number[] = [];
  const max = Math.max(OFFER_STEP, Math.floor(maxDiscount / OFFER_STEP) * OFFER_STEP);
  for (let off = max; off >= OFFER_STEP; off -= OFFER_STEP) {
    const amount = price - off;
    if (amount >= OFFER_STEP) steps.push(amount);
  }
  return steps;
}

/** Where to start the picker: about a third of the way down from the top. */
export function initialStepIndex(count: number): number {
  return Math.max(0, count - 1 - Math.floor((count - 1) / 3));
}

export type OfferReaction = "STRONG_OFFER" | "FAIR_OFFER" | "LOW_BALL";

/** Terminal-style line under the amount; by position in the range (index 0 = lowest). */
export function offerReaction(index: number, count: number): OfferReaction {
  if (count <= 1) return "STRONG_OFFER";
  const pos = index / (count - 1);
  if (pos >= 2 / 3) return "STRONG_OFFER";
  if (pos >= 1 / 3) return "FAIR_OFFER";
  return "LOW_BALL";
}

export interface OfferProduct {
  id: string;
  name: string;
  slug: string;
  image: string | null;
  weight: number | null;
  category: "apparel" | "footwear" | "accessories" | null;
}

export interface AcceptedOffer {
  status: "accepted" | "ordered" | "expired" | "declined" | "auto_declined" | "pending";
  amount: number;
  list_price: number;
  size: string | null;
  expires_at: string | null;
  customer_name: string;
  email: string;
  product: OfferProduct;
}

/** The one checkout line for an accepted offer: offered price, quantity 1. */
export function offerCartItem(offer: AcceptedOffer): CartItem {
  const size = offer.size ?? "ONE_SIZE";
  return {
    id: offer.product.id,
    name: offer.product.name,
    slug: offer.product.slug,
    price: offer.amount,
    sizes: offer.size ? [offer.size] : [],
    size_stock: offer.size ? { [offer.size]: 1 } : {},
    stock_status: "in_stock",
    is_new: false,
    quantity: 1,
    image_url: offer.product.image ? [offer.product.image] : [],
    weight: offer.product.weight ?? undefined,
    category: offer.product.category,
    selectedSize: size,
    cart_quantity: 1,
  };
}

/** "47:59" style time left of the hold, or null once it has ended. */
export function holdLeft(expiresAt: string | null, now: number): string | null {
  if (!expiresAt) return null;
  const ms = Date.parse(expiresAt) - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, "0")}H ${String(m).padStart(2, "0")}M`;
}
