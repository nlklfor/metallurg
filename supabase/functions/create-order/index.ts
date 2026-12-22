import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { render } from "npm:@react-email/render@^2";
import React from "npm:react@^19";
import { Resend } from "npm:resend@^6";
import { OrderConfirmationEmail } from "../_shared/emails/OrderConfirmationEmail.tsx";
import { corsHeaders as buildCors } from "../_shared/cors.ts";

const CORS_ALLOW_HEADERS = "Content-Type, Authorization";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const RESEND_FROM_EMAIL = Deno.env.get("RESEND_FROM_EMAIL") ?? "METALLURG <onboarding@resend.dev>";
// Resend's constructor throws synchronously on an empty key, so it's only
// instantiated when a key is actually configured — until then, the
// confirmation email is skipped but order creation still works.
const resend = RESEND_API_KEY ? new Resend(RESEND_API_KEY) : null;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Classic Nova Poshta domestic API (api.novaposhta.ua) — apiKey sent directly
// in every request body. Key comes from new.novaposhta.ua/dashboard/settings/developers.
const NOVA_POSHTA_API_KEY = Deno.env.get("NOVA_POSHTA_API_KEY") ?? "";
const NOVA_POSHTA_SENDER_CITY_REF = Deno.env.get("NOVA_POSHTA_SENDER_CITY_REF") ?? "";
const NP_API_URL = "https://api.novaposhta.ua/v2.0/json/";

// Same alphabet/format as src/utils/orderUtils.ts generateOrderNumber() —
// kept in sync manually since Deno can't import across the Vite/Node boundary.
const ORDER_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function generateOrderNumber(): string {
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += ORDER_CODE_CHARS[Math.floor(Math.random() * ORDER_CODE_CHARS.length)];
  }
  return `MTL-${code}`;
}

const TELEGRAM_BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const TELEGRAM_CHAT_ID = Deno.env.get("TELEGRAM_CHAT_ID") ?? "";

// Same rules as src/utils/phone.ts on the site (keep in sync): 380XXXXXXXXX.
function normalizeUaPhone(input: string): string | null {
  const digits = input.replace(/\D/g, "");
  let n = digits;
  if (n.length === 9) n = "380" + n;
  else if (n.length === 10 && n.startsWith("0")) n = "38" + n;
  else if (n.length === 11 && n.startsWith("80")) n = "3" + n;
  return /^380\d{9}$/.test(n) ? n : null;
}

interface OwnerAlert {
  orderNumber: string;
  customerName: string;
  contact: string;
  phone: string | null;
  shippingZone: string;
  city: string | null;
  npBranch: string | null;
  country: string | null;
  items: { name: string; selectedSize: string | number | null; cart_quantity: number }[];
  deliveryCost: number;
  promoCode: string | null;
  discount: number;
  offer: boolean;
  totalPrice: number;
}

// Plain text (no parse_mode), so customer-typed names can't break formatting.
async function sendOwnerAlert(a: OwnerAlert): Promise<void> {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    console.error("create-order: TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not set, alert skipped");
    return;
  }
  const lines = [
    `// NEW_ORDER_DETECTED`,
    ``,
    `ID: ${a.orderNumber}`,
    `CUSTOMER: ${a.customerName}`,
    `CONTACT: ${a.contact}`,
    ...(a.phone ? [`PHONE: +${a.phone}`] : []),
    `SHIPPING: ${a.shippingZone}`,
    ...(a.country ? [`COUNTRY: ${a.country}`] : []),
    ...(a.city ? [`CITY: ${a.city}`] : []),
    ...(a.npBranch ? [`BRANCH: ${a.npBranch}`] : []),
    ``,
    `ITEMS:`,
    ...a.items.map((i) => `  ${i.name} x${i.cart_quantity} (size: ${i.selectedSize ?? "—"})`),
    ``,
    ...(a.offer ? [`OFFER: accepted price`] : []),
    ...(a.discount ? [`PROMO: ${a.promoCode} (-${a.discount} UAH)`] : []),
    ...(a.deliveryCost ? [`DELIVERY: ${a.deliveryCost} UAH`] : []),
    `TOTAL: ${a.totalPrice} UAH`,
  ];
  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: lines.join("\n") }),
    });
    if (!res.ok) console.error("create-order: telegram alert failed", res.status, await res.text());
  } catch (err) {
    console.error("create-order: telegram alert error", err);
  }
}

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 5;

async function isRateLimited(identifier: string): Promise<boolean> {
  const windowStart = new Date(Date.now() - RATE_LIMIT_WINDOW_MS).toISOString();
  const { count } = await supabase
    .from("lookup_attempts")
    .select("*", { count: "exact", head: true })
    .eq("identifier", identifier)
    .eq("source", "create-order")
    .gte("created_at", windowStart);
  if ((count ?? 0) >= RATE_LIMIT_MAX_ATTEMPTS) return true;
  await supabase.from("lookup_attempts").insert({ identifier, source: "create-order" });
  return false;
}

interface IncomingItem {
  product_id: string;
  selectedSize: string | number | null;
  cart_quantity: number;
}

interface CreateOrderRequest {
  customer_name: string;
  contact: string;
  customer_email?: string;
  shipping_zone: "Ukraine" | "International";
  city?: string;
  city_ref?: string;
  np_branch?: string;
  warehouse_ref?: string;
  recipient_phone?: string;
  country?: string;
  promo_code?: string;
  // Accepted MAKE_OFFER: checkout of that one item at the offered price.
  offer_token?: string;
  items: IncomingItem[];
}

// Promo errors raised by create_order(); the discount itself is computed there.
const PROMO_CODE_RE = /^[A-Z0-9_-]{3,32}$/;
const OFFER_TOKEN_RE = /^[0-9a-f]{48}$/;

async function callNovaPoshta(
  modelName: string,
  calledMethod: string,
  methodProperties: Record<string, unknown>
) {
  const res = await fetch(NP_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      apiKey: NOVA_POSHTA_API_KEY,
      modelName,
      calledMethod,
      methodProperties,
    }),
  });
  return res.json();
}

async function fetchDeliveryCost(
  cityRef: string,
  weightKg: number,
  declaredValueUah: number
): Promise<number> {
  const json = await callNovaPoshta("InternetDocument", "getDocumentPrice", {
    CitySender: NOVA_POSHTA_SENDER_CITY_REF,
    CityRecipient: cityRef,
    Weight: weightKg.toFixed(2),
    ServiceType: "WarehouseWarehouse",
    Cost: String(Math.max(1, Math.round(declaredValueUah))),
    CargoType: "Parcel",
    SeatsAmount: "1",
  });
  if (!json.success || !json.data?.[0]?.Cost) {
    console.error("NP delivery-cost error:", JSON.stringify(json));
    throw new Error("NP_DELIVERY_COST_FAILED");
  }
  return Math.round(Number(json.data[0].Cost));
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCors(req, CORS_ALLOW_HEADERS);
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: corsHeaders });
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";

  try {
    if (await isRateLimited(ip)) {
      return new Response(JSON.stringify({ error: "RATE_LIMITED" }), {
        status: 429,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let body: CreateOrderRequest;
    try {
      body = await req.json();
    } catch {
      return new Response(JSON.stringify({ error: "INVALID_JSON" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (
      !body.items?.length ||
      !body.customer_name?.trim() ||
      !body.contact?.trim() ||
      (body.shipping_zone !== "Ukraine" && body.shipping_zone !== "International")
    ) {
      return new Response(JSON.stringify({ error: "VALIDATION_ERROR" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // Required for the Nova Poshta waybill. Optional for now so a browser
    // with the previous site build still checks out; becomes required once
    // the new checkout is live everywhere.
    const recipientPhone =
      body.shipping_zone === "Ukraine" && body.recipient_phone
        ? normalizeUaPhone(String(body.recipient_phone))
        : null;
    if (body.shipping_zone === "Ukraine" && body.recipient_phone && !recipientPhone) {
      return new Response(JSON.stringify({ error: "VALIDATION_ERROR", detail: "invalid phone" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (body.shipping_zone === "Ukraine" && (!body.city_ref || !body.np_branch)) {
      return new Response(
        JSON.stringify({ error: "VALIDATION_ERROR", detail: "city/warehouse required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    if (body.shipping_zone === "International" && (!body.country?.trim() || !body.city?.trim())) {
      return new Response(
        JSON.stringify({ error: "VALIDATION_ERROR", detail: "country/city required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    const promoCode = body.promo_code?.trim().toUpperCase() || null;
    if (promoCode && !PROMO_CODE_RE.test(promoCode)) {
      return new Response(JSON.stringify({ error: "PROMO_NOT_FOUND" }), {
        status: 409,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const offerToken = body.offer_token?.trim().toLowerCase() || null;
    if (offerToken && (!OFFER_TOKEN_RE.test(offerToken) || promoCode || body.items.length !== 1)) {
      return new Response(JSON.stringify({ error: "OFFER_MISMATCH" }), {
        status: 409,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // Free-text field; cap it so it can't bloat the order row or the alert.
    const country = body.country?.trim().slice(0, 64) || null;
    const customerEmail = body.customer_email?.trim() || null;
    if (customerEmail && !EMAIL_REGEX.test(customerEmail)) {
      return new Response(JSON.stringify({ error: "VALIDATION_ERROR", detail: "invalid email" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // --- Re-fetch authoritative product data; never trust client price/name/stock ---
    const productIds = [...new Set(body.items.map((i) => i.product_id))];
    const { data: products, error: productsError } = await supabase
      .from("products")
      .select("id, name, price, weight, stock_status, size_stock, quantity, image_url, drop_at")
      .in("id", productIds);

    if (productsError || !products || products.length !== productIds.length) {
      return new Response(JSON.stringify({ error: "PRODUCT_NOT_FOUND" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const productMap = new Map(products.map((p) => [p.id, p]));

    // Accepted offer: its price replaces the list price. create_order() checks
    // the token, item, size and price again inside the order transaction.
    let offerAmount: number | null = null;
    if (offerToken) {
      const { data: offer } = await supabase
        .from("offers")
        .select("product_id, amount, status, expires_at")
        .eq("token", offerToken)
        .maybeSingle();
      if (!offer || offer.status !== "accepted" || Date.parse(offer.expires_at) <= Date.now()) {
        return new Response(JSON.stringify({ error: "OFFER_NOT_ACTIVE" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (offer.product_id !== body.items[0].product_id) {
        return new Response(JSON.stringify({ error: "OFFER_MISMATCH" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      offerAmount = offer.amount;
    }

    for (const item of body.items) {
      const product = productMap.get(item.product_id);
      // An accepted offer's unit is already held, so its last unit may show as archived.
      if (!product || (product.stock_status === "out_of_stock" && offerAmount === null)) {
        return new Response(
          JSON.stringify({ error: "OUT_OF_STOCK", product_id: item.product_id }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      // DECLASSIFIED drop: not for sale before drop_at, whatever the browser says.
      if (product.drop_at && Date.parse(product.drop_at) > Date.now()) {
        return new Response(
          JSON.stringify({ error: "NOT_RELEASED", product_id: item.product_id }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    const serverItems = body.items.map((item) => {
      const product = productMap.get(item.product_id)!;
      return {
        product_id: item.product_id,
        name: product.name,
        selectedSize: item.selectedSize,
        price: offerAmount ?? product.price,
        cart_quantity: item.cart_quantity,
      };
    });

    const itemsTotal = serverItems.reduce((t, i) => t + i.price * i.cart_quantity, 0);

    // --- Delivery cost (Ukraine only) ---
    let deliveryCost = 0;
    if (body.shipping_zone === "Ukraine") {
      const totalWeightKg = body.items.reduce((sum, item) => {
        const product = productMap.get(item.product_id)!;
        const parsed = parseFloat(product.weight ?? "");
        const unitWeight = Number.isFinite(parsed) ? parsed : 0.5;
        return sum + unitWeight * item.cart_quantity;
      }, 0);

      try {
        deliveryCost = await fetchDeliveryCost(body.city_ref!, totalWeightKg, itemsTotal);
      } catch {
        return new Response(JSON.stringify({ error: "NP_DELIVERY_COST_FAILED" }), {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Gross total; create_order() subtracts the promo discount itself.
    const totalPrice = itemsTotal + deliveryCost;

    // --- Create order (atomic stock decrement + insert), retry order_number collisions ---
    let order = null;
    let lastError: { message?: string } | null = null;
    for (let attempt = 0; attempt < 3 && !order; attempt++) {
      const orderNumber = generateOrderNumber();
      const { data, error } = await supabase.rpc("create_order", {
        p_order_number: orderNumber,
        p_customer_name: body.customer_name.trim(),
        p_contact: body.contact.trim(),
        p_shipping_zone: body.shipping_zone,
        p_city:
          body.shipping_zone === "Ukraine" ? (body.city ?? null) : (body.city?.trim() ?? null),
        p_np_branch: body.shipping_zone === "Ukraine" ? (body.np_branch ?? null) : null,
        p_items: serverItems,
        p_total_price: totalPrice,
        p_delivery_cost: deliveryCost,
        p_customer_email: customerEmail,
        p_country: body.shipping_zone === "International" ? country : null,
        p_city_ref: body.shipping_zone === "Ukraine" ? (body.city_ref ?? null) : null,
        p_warehouse_ref:
          body.shipping_zone === "Ukraine" ? (body.warehouse_ref?.slice(0, 64) ?? null) : null,
        p_recipient_phone: recipientPhone,
        p_promo_code: promoCode,
        p_offer_token: offerToken,
      });
      if (error) {
        lastError = error;
        if (error.message?.includes("duplicate key") && error.message?.includes("order_number")) {
          continue; // retry with a new order number
        }
        break; // any other error (stock, validation) is not retryable
      }
      order = data;
    }

    if (!order) {
      const msg = lastError?.message ?? "";
      if (msg.startsWith("INSUFFICIENT_STOCK")) {
        const [, productId, size] = msg.split(":");
        return new Response(
          JSON.stringify({
            error: "INSUFFICIENT_STOCK",
            product_id: productId,
            size: size || null,
          }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      if (msg.startsWith("OFFER_")) {
        return new Response(JSON.stringify({ error: msg.split(":")[0] }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (msg.startsWith("PROMO_")) {
        const [code, minOrder] = msg.split(":");
        return new Response(
          JSON.stringify({ error: code, min_order: minOrder ? Number(minOrder) : undefined }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      if (msg.startsWith("PRODUCT_NOT_FOUND") || msg.startsWith("MISSING_SIZE")) {
        return new Response(JSON.stringify({ error: "VALIDATION_ERROR", detail: msg }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      console.error("create-order RPC error:", msg);
      return new Response(JSON.stringify({ error: "ORDER_CREATION_FAILED" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Owner alert in Telegram. Sent from here (not from the browser) so it
    // can't be skipped by a closed tab or re-triggered for someone else's
    // order code. Best-effort: a Telegram outage must not fail the order.
    await sendOwnerAlert({
      orderNumber: order.order_number,
      customerName: body.customer_name.trim(),
      contact: body.contact.trim(),
      phone: recipientPhone,
      shippingZone: body.shipping_zone,
      city: body.city?.trim() || null,
      npBranch: body.shipping_zone === "Ukraine" ? (body.np_branch ?? null) : null,
      country: body.shipping_zone === "International" ? country : null,
      items: serverItems,
      deliveryCost,
      promoCode: order.promo_code ?? null,
      discount: order.discount ?? 0,
      offer: offerAmount !== null,
      totalPrice: order.total_price,
    });

    // Confirmation email is best-effort — the order already exists — so a
    // Resend failure here shouldn't turn a successful order into an error response.
    if (customerEmail && resend) {
      try {
        const emailItems = serverItems.map((item) => ({
          ...item,
          imageUrl: productMap.get(item.product_id)?.image_url?.[0] ?? null,
        }));
        const html = await render(
          React.createElement(OrderConfirmationEmail, {
            orderNumber: order.order_number,
            customerName: body.customer_name.trim(),
            items: emailItems,
            itemsTotal,
            deliveryCost,
            totalPrice: order.total_price,
            promoCode: order.promo_code ?? null,
            discount: order.discount ?? 0,
            shippingZone: body.shipping_zone,
            city:
              body.shipping_zone === "Ukraine" ? (body.city ?? null) : (body.city?.trim() ?? null),
            npBranch: body.shipping_zone === "Ukraine" ? (body.np_branch ?? null) : null,
          })
        );
        const { error: emailError } = await resend.emails.send({
          from: RESEND_FROM_EMAIL,
          to: [customerEmail],
          subject: `Order ${order.order_number} confirmed — METALLURG™`,
          html,
        });
        if (emailError) {
          console.error("create-order confirmation email error:", emailError);
        }
      } catch (emailErr) {
        console.error("create-order confirmation email error:", emailErr);
      }
    }

    return new Response(JSON.stringify({ order }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("create-order error:", err);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
