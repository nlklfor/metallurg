import { EDGE_FUNCTIONS_BASE_URL } from "@/lib/constants/order";
import type { Promo } from "@/utils/promo";

export type PromoError = "INVALID" | "NOT_FOUND" | "USED_UP" | "RATE_LIMITED" | "INTERNAL";

export class PromoCheckError extends Error {
  code: PromoError;
  constructor(code: PromoError) {
    super(code);
    this.code = code;
  }
}

/** Ask check-promo whether a code is usable. Preview only; the order re-checks it. */
export async function checkPromo(code: string): Promise<Promo> {
  const res = await fetch(`${EDGE_FUNCTIONS_BASE_URL}/check-promo`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  }).catch(() => null);
  if (!res) throw new PromoCheckError("INTERNAL");
  const body = (await res.json().catch(() => null)) as (Promo & { error?: PromoError }) | null;
  if (!res.ok || !body || body.error) throw new PromoCheckError(body?.error ?? "INTERNAL");
  return body;
}
