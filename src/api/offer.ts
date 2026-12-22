import { EDGE_FUNCTIONS_BASE_URL } from "@/lib/constants/order";
import type { AcceptedOffer } from "@/utils/offer";

// MAKE_OFFER edge function (supabase/functions/offer).

export type OfferError =
  | "VALIDATION_ERROR"
  | "OFFERS_CLOSED"
  | "OFFER_TOO_HIGH"
  | "OFFER_OUT_OF_RANGE"
  | "OFFER_PENDING"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "INTERNAL";

export class OfferRequestError extends Error {
  code: OfferError;
  constructor(code: OfferError) {
    super(code);
    this.code = code;
  }
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${EDGE_FUNCTIONS_BASE_URL}/offer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!res) throw new OfferRequestError("INTERNAL");
  const json = (await res.json().catch(() => null)) as (T & { error?: OfferError }) | null;
  if (!res.ok || !json || json.error) throw new OfferRequestError(json?.error ?? "INTERNAL");
  return json;
}

export interface OfferInput {
  product_id: string;
  size: string | null;
  amount: number;
  name: string;
  email: string;
  contact?: string;
}

export type OfferResult = { status: "pending"; link_code: string };

export const submitOffer = (input: OfferInput) => call<OfferResult>({ action: "submit", ...input });

export const getOffer = (token: string) => call<AcceptedOffer>({ action: "get", token });
