import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders as buildCors } from "../_shared/cors.ts";

// Checkout's "APPLY" button: is this promo code usable, and what is it worth?
// Display only. create-order re-checks the code and computes the discount
// inside the order transaction (create_order), so nothing here is trusted.
//
// POST { code } → { code, kind, value, min_order } | { error }
// Errors: INVALID 400 · NOT_FOUND 404 (unknown or paused) · USED_UP 409 ·
//         RATE_LIMITED 429 · INTERNAL 500

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

const CORS_ALLOW_HEADERS = "authorization, x-client-info, apikey, content-type";
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_IP = 15;
// Unknown codes from everyone together: guessing codes stays impractical even
// if the IP header can be faked.
const MAX_MISSES_GLOBAL = 150;
const CODE = /^[A-Z0-9_-]{3,32}$/;

async function countAttempts(identifier: string, source: string): Promise<number> {
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const { count } = await supabase
    .from("lookup_attempts")
    .select("*", { count: "exact", head: true })
    .eq("identifier", identifier)
    .eq("source", source)
    .gte("created_at", since);
  return count ?? 0;
}

Deno.serve(async (req: Request) => {
  const cors = buildCors(req, CORS_ALLOW_HEADERS);
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...cors, "Content-Type": "application/json" },
    });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  try {
    const body = await req.json().catch(() => null);
    const code = body && typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
    if (!CODE.test(code)) return json({ error: "INVALID" }, 400);

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    if (
      (await countAttempts(ip, "check-promo")) >= MAX_PER_IP ||
      (await countAttempts("*", "check-promo-miss")) >= MAX_MISSES_GLOBAL
    ) {
      return json({ error: "RATE_LIMITED" }, 429);
    }
    await supabase.from("lookup_attempts").insert({ identifier: ip, source: "check-promo" });

    const { data: promo } = await supabase
      .from("promo_codes")
      .select("code, kind, value, max_uses, uses, min_order, active")
      .eq("code", code)
      .maybeSingle();

    if (!promo || !promo.active) {
      await supabase
        .from("lookup_attempts")
        .insert({ identifier: "*", source: "check-promo-miss" });
      return json({ error: "NOT_FOUND" }, 404);
    }
    if (promo.max_uses !== null && promo.uses >= promo.max_uses) {
      return json({ error: "USED_UP" }, 409);
    }

    return json({
      code: promo.code,
      kind: promo.kind,
      value: promo.value,
      min_order: promo.min_order,
    });
  } catch (err) {
    console.error("check-promo error:", err);
    return json({ error: "INTERNAL" }, 500);
  }
});
