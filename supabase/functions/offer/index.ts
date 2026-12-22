import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders as buildCors } from "../_shared/cors.ts";

// MAKE_OFFER, public side.
//
//   POST { action: "submit", product_id, size, amount, name, email, contact? }
//     → { status: "pending", link_code }; the owner gets a Telegram alert.
//     The amount must be on the item's range: price − offer_max_discount up to
//     price − 50, in 50 UAH steps (same rule as offerSteps() on the site).
//   POST { action: "get", token } → the accepted offer behind a checkout link
//
// Errors: VALIDATION_ERROR 400 · OFFERS_CLOSED 409 (switched off, archived,
// classified or that size sold out) · OFFER_TOO_HIGH 400 (not below the price)
// · OFFER_OUT_OF_RANGE 400 (not on the item's range / step)
// · OFFER_PENDING 409 (same email already waiting on this item) · NOT_FOUND 404
// · RATE_LIMITED 429 · INTERNAL 500

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

const TELEGRAM_BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const TELEGRAM_CHAT_ID = Deno.env.get("TELEGRAM_CHAT_ID") ?? "";

const CORS_ALLOW_HEADERS = "authorization, x-client-info, apikey, content-type";
const DAY_MS = 24 * 60 * 60 * 1000;
const SUBMITS_PER_IP_PER_DAY = 5;
const SUBMITS_GLOBAL_PER_DAY = 300;
const GETS_PER_IP = 30; // per 10 min
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[0-9a-f]{48}$/;
const OFFER_STEP = 50; // UAH

async function countSince(identifier: string, source: string, ms: number): Promise<number> {
  const { count } = await supabase
    .from("lookup_attempts")
    .select("*", { count: "exact", head: true })
    .eq("identifier", identifier)
    .eq("source", source)
    .gte("created_at", new Date(Date.now() - ms).toISOString());
  return count ?? 0;
}

// Plain text (no parse_mode), so customer-typed names can't break formatting.
async function ownerAlert(lines: string[]): Promise<void> {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    console.error("offer: TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not set, alert skipped");
    return;
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: lines.join("\n") }),
    });
    if (!res.ok) console.error("offer: telegram alert failed", res.status, await res.text());
  } catch (err) {
    console.error("offer: telegram alert error", err);
  }
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

Deno.serve(async (req: Request) => {
  const cors = buildCors(req, CORS_ALLOW_HEADERS);
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...cors, "Content-Type": "application/json" },
    });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return json({ error: "VALIDATION_ERROR" }, 400);

    // ─── Checkout link ───────────────────────────────────────────────────────
    if (body.action === "get") {
      const token = text(body.token, 64).toLowerCase();
      if (!TOKEN.test(token)) return json({ error: "NOT_FOUND" }, 404);
      if ((await countSince(ip, "offer-get", 10 * 60 * 1000)) >= GETS_PER_IP) {
        return json({ error: "RATE_LIMITED" }, 429);
      }
      await supabase.from("lookup_attempts").insert({ identifier: ip, source: "offer-get" });

      const { data: offer } = await supabase
        .from("offers")
        .select(
          "status, amount, list_price, size, expires_at, customer_name, email, products(id, name, slug, image_url, weight, category)"
        )
        .eq("token", token)
        .maybeSingle();
      if (!offer || !offer.products) return json({ error: "NOT_FOUND" }, 404);

      // Accepted but past expiry, before the 5-minute job has run.
      const status =
        offer.status === "accepted" && Date.parse(offer.expires_at) <= Date.now()
          ? "expired"
          : offer.status;
      const p = offer.products as unknown as {
        id: string;
        name: string;
        slug: string;
        image_url: string[] | null;
        weight: string | null;
        category: string | null;
      };
      const weight = parseFloat(p.weight ?? "");
      return json({
        status,
        amount: offer.amount,
        list_price: offer.list_price,
        size: offer.size,
        expires_at: offer.expires_at,
        // Prefill for checkout; only the person holding the link sees them.
        customer_name: offer.customer_name,
        email: offer.email,
        product: {
          id: p.id,
          name: p.name,
          slug: p.slug,
          image: p.image_url?.[0] ?? null,
          weight: Number.isFinite(weight) ? weight : null,
          category: p.category,
        },
      });
    }

    if (body.action !== "submit") return json({ error: "VALIDATION_ERROR" }, 400);

    // ─── New offer ───────────────────────────────────────────────────────────
    const productId = text(body.product_id, 36);
    const size = text(body.size, 20) || null;
    const amount = Number(body.amount);
    const name = text(body.name, 100);
    const email = text(body.email, 200).toLowerCase();
    const contact = text(body.contact, 100) || null;
    if (
      !UUID.test(productId) ||
      !Number.isInteger(amount) ||
      amount < 1 ||
      !name ||
      !EMAIL_REGEX.test(email)
    ) {
      return json({ error: "VALIDATION_ERROR" }, 400);
    }

    if (
      (await countSince(ip, "offer-submit", DAY_MS)) >= SUBMITS_PER_IP_PER_DAY ||
      (await countSince("*", "offer-submit", DAY_MS)) >= SUBMITS_GLOBAL_PER_DAY
    ) {
      return json({ error: "RATE_LIMITED" }, 429);
    }
    await supabase.from("lookup_attempts").insert([
      { identifier: ip, source: "offer-submit" },
      { identifier: "*", source: "offer-submit" },
    ]);

    const { data: product } = await supabase
      .from("products")
      .select(
        "id, name, price, stock_status, size_stock, quantity, drop_at, offers_open, offer_max_discount"
      )
      .eq("id", productId)
      .maybeSingle();
    if (!product) return json({ error: "NOT_FOUND" }, 404);

    const sizeStock = (product.size_stock ?? {}) as Record<string, number>;
    const hasSizes = Object.keys(sizeStock).length > 0;
    const inStock = hasSizes
      ? !!size && Number(sizeStock[size] ?? 0) > 0
      : (product.quantity ?? 0) > 0;
    if (
      !product.offers_open ||
      product.stock_status !== "in_stock" ||
      (product.drop_at && Date.parse(product.drop_at) > Date.now()) ||
      !inStock
    ) {
      return json({ error: "OFFERS_CLOSED" }, 409);
    }
    if (amount >= product.price) return json({ error: "OFFER_TOO_HIGH" }, 400);
    const off = product.price - amount;
    if (
      off % OFFER_STEP !== 0 ||
      off > (product.offer_max_discount ?? 500) ||
      amount < OFFER_STEP
    ) {
      return json({ error: "OFFER_OUT_OF_RANGE" }, 400);
    }

    const { count: pending } = await supabase
      .from("offers")
      .select("*", { count: "exact", head: true })
      .eq("product_id", product.id)
      .eq("email", email)
      .eq("status", "pending");
    if ((pending ?? 0) > 0) return json({ error: "OFFER_PENDING" }, 409);

    const { data: offer, error: insertError } = await supabase
      .from("offers")
      .insert({
        product_id: product.id,
        size: hasSizes ? size : null,
        amount,
        list_price: product.price,
        customer_name: name,
        email,
        contact,
      })
      .select("link_code")
      .single();
    if (insertError || !offer) {
      console.error("offer insert error:", insertError);
      return json({ error: "INTERNAL" }, 500);
    }

    const pct = Math.round((amount / product.price) * 100);
    await ownerAlert([
      `// NEW_OFFER`,
      ``,
      `OBJECT: ${product.name}${hasSizes ? ` (size: ${size})` : ""}`,
      `OFFER: ${amount} UAH (${pct}% of ${product.price} UAH)`,
      `FROM: ${name}`,
      `EMAIL: ${email}`,
      ...(contact ? [`CONTACT: ${contact}`] : []),
      ``,
      `Accept or decline in admin → OFFERS.`,
    ]);

    return json({ status: "pending", link_code: offer.link_code });
  } catch (err) {
    console.error("offer error:", err);
    return json({ error: "INTERNAL" }, 500);
  }
});
