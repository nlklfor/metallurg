import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { render } from "npm:@react-email/render@^2";
import React from "npm:react@^19";
import { Resend } from "npm:resend@^6";
import { OfferEmail } from "../_shared/emails/OfferEmail.tsx";

// MAKE_OFFER, admin side: accept or decline a pending offer.
//
//   POST { offer_id, action: "accept" | "decline" } → { offer, emailed }
//
// Admin-only: the caller's Supabase JWT must belong to a row in public.admins
// (is_admin(), as in nova-poshta-ttn). Accept holds one unit and sets a 48 h
// checkout token (accept_offer()); the customer gets an email with the link.
// The Telegram message (if they linked the bot) is sent by the bot itself.
// Errors: OFFER_NOT_PENDING 409 · OFFER_NO_STOCK 409 · Forbidden 403

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const service = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const RESEND_FROM_EMAIL = Deno.env.get("RESEND_FROM_EMAIL") ?? "METALLURG <onboarding@resend.dev>";
const resend = RESEND_API_KEY ? new Resend(RESEND_API_KEY) : null;
// Links in the email. Set SITE_URL once the custom domain is live.
const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://metallurg.vercel.app").replace(/\/+$/, "");
const HOLD_HOURS = 48;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const asCaller = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: isAdmin, error: adminErr } = await asCaller.rpc("is_admin");
  if (adminErr || isAdmin !== true) return json({ error: "Forbidden" }, 403);

  const body = await req.json().catch(() => null);
  const offerId = typeof body?.offer_id === "string" ? body.offer_id : "";
  const action = body?.action;
  if (!UUID.test(offerId) || (action !== "accept" && action !== "decline")) {
    return json({ error: "VALIDATION_ERROR" }, 400);
  }

  const { data: offer, error } =
    action === "accept"
      ? await service.rpc("accept_offer", { p_offer_id: offerId, p_hours: HOLD_HOURS })
      : await service.rpc("decline_offer", { p_offer_id: offerId });
  if (error) {
    const code = (error.message ?? "").split(":")[0];
    if (
      ["OFFER_NOT_PENDING", "OFFER_NO_STOCK", "OFFER_NOT_FOUND", "PRODUCT_NOT_FOUND"].includes(code)
    ) {
      return json({ error: code }, 409);
    }
    console.error("respond-offer rpc error:", error);
    return json({ error: "INTERNAL" }, 500);
  }

  // Email is best-effort: the decision is saved either way.
  let emailed = false;
  if (resend) {
    try {
      const { data: product } = await service
        .from("products")
        .select("name, slug")
        .eq("id", offer.product_id)
        .single();
      const html = await render(
        React.createElement(OfferEmail, {
          accepted: action === "accept",
          name: offer.customer_name,
          productName: product?.name ?? "Object",
          size: offer.size,
          amount: offer.amount,
          listPrice: offer.list_price,
          checkoutUrl: action === "accept" ? `${SITE_URL}/offer/${offer.token}` : undefined,
          expiresAt: offer.expires_at ?? undefined,
          productUrl: product?.slug ? `${SITE_URL}/product/${product.slug}` : undefined,
        })
      );
      const { error: emailError } = await resend.emails.send({
        from: RESEND_FROM_EMAIL,
        to: [offer.email],
        subject:
          action === "accept"
            ? "Your offer was accepted — METALLURG™"
            : "Your offer was declined — METALLURG™",
        html,
      });
      if (emailError) console.error("respond-offer email error:", emailError);
      else emailed = true;
    } catch (err) {
      console.error("respond-offer email error:", err);
    }
  }

  return json({ offer, emailed });
});
