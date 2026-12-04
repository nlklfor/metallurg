import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders as buildCors } from "../_shared/cors.ts";

// REQUEST_OBJECT: a customer asks for a piece that isn't in the archive.
// Validates, stores it in object_requests and sends the owner a Telegram
// alert (same bot and chat as contact-form). The owner replies to `contact`.
//
// Body: multipart/form-data (fields + up to 3 `photos`, shrunk in the browser)
// or JSON without photos. Photos go to the private request-images bucket and
// are forwarded to the Telegram chat.

const BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN")!;
const CHAT_ID = Deno.env.get("TELEGRAM_CHAT_ID")!;
const SITE_URL = (Deno.env.get("SITE_URL") ?? "https://metallurg.vercel.app").replace(/\/+$/, "");

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

const CORS_ALLOW_HEADERS = "authorization, x-client-info, apikey, content-type";
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 3;
const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 4 * 1024 * 1024; // = bucket limit
const PHOTO_BUCKET = "request-images";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function isRateLimited(identifier: string): Promise<boolean> {
  const windowStart = new Date(Date.now() - RATE_LIMIT_WINDOW_MS).toISOString();
  const { count } = await supabase
    .from("lookup_attempts")
    .select("*", { count: "exact", head: true })
    .eq("identifier", identifier)
    .eq("source", "request-object")
    .gte("created_at", windowStart);
  if ((count ?? 0) >= RATE_LIMIT_MAX_ATTEMPTS) return true;
  await supabase.from("lookup_attempts").insert({ identifier, source: "request-object" });
  return false;
}

type Photo = {
  bytes: Uint8Array<ArrayBuffer>;
  type: "image/jpeg" | "image/png" | "image/webp";
  ext: string;
};

/** Image type from the file's first bytes (the declared type is not trusted). */
function sniffImage(b: Uint8Array): Omit<Photo, "bytes"> | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: "image/jpeg", ext: "jpg" };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return { type: "image/png", ext: "png" };
  if (
    String.fromCharCode(...b.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...b.subarray(8, 12)) === "WEBP"
  )
    return { type: "image/webp", ext: "webp" };
  return null;
}

/** Fields + photos from a multipart or JSON body; null when malformed. */
async function readBody(
  req: Request
): Promise<{ body: Record<string, unknown>; photos: Photo[] } | null> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) return null;
    const body: Record<string, unknown> = {};
    for (const key of ["model", "size", "budget", "contact", "notes", "source_product_id"]) {
      const v = form.get(key);
      if (typeof v === "string") body[key] = v;
    }
    const files = form.getAll("photos").filter((f): f is File => f instanceof File);
    if (files.length > MAX_PHOTOS) return null;
    const photos: Photo[] = [];
    for (const f of files) {
      if (f.size === 0 || f.size > MAX_PHOTO_BYTES) return null;
      const bytes = new Uint8Array(await f.arrayBuffer());
      const kind = sniffImage(bytes);
      if (!kind) return null;
      photos.push({ bytes, ...kind });
    }
    return { body, photos };
  }
  const body = await req.json().catch(() => null);
  return body && typeof body === "object" ? { body, photos: [] } : null;
}

/** Forward the photos to the chat as a reply to the alert. */
async function sendPhotos(photos: Photo[], replyTo: number | undefined, caption: string) {
  const form = new FormData();
  form.append("chat_id", CHAT_ID);
  if (replyTo) form.append("reply_parameters", JSON.stringify({ message_id: replyTo }));
  const blob = (p: Photo) => new Blob([p.bytes], { type: p.type });
  let method: string;
  if (photos.length === 1) {
    method = "sendPhoto";
    form.append("photo", blob(photos[0]), `0.${photos[0].ext}`);
    form.append("caption", caption);
  } else {
    method = "sendMediaGroup";
    form.append(
      "media",
      JSON.stringify(
        photos.map((_, i) => ({
          type: "photo",
          media: `attach://p${i}`,
          ...(i === 0 ? { caption } : {}),
        }))
      )
    );
    photos.forEach((p, i) => form.append(`p${i}`, blob(p), `${i}.${p.ext}`));
  }
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) console.error("request-object telegram photos error:", await res.text());
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
}

/** Trimmed string within [min, max] chars, "" when empty and optional, null when invalid. */
function text(value: unknown, min: number, max: number, required: boolean): string | null {
  if (value == null || value === "") return required ? null : "";
  if (typeof value !== "string") return null;
  const t = value.trim();
  if (!t) return required ? null : "";
  return t.length >= min && t.length <= max ? t : null;
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCors(req, CORS_ALLOW_HEADERS);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  try {
    const parsed = await readBody(req);
    if (!parsed) return json({ error: "INVALID" }, 400);
    const { body, photos } = parsed;

    const model = text(body.model, 2, 200, true);
    const size = text(body.size, 1, 20, false);
    const contact = text(body.contact, 3, 100, true);
    const notes = text(body.notes, 1, 1000, false);
    const budgetRaw = body.budget;
    const budget =
      budgetRaw == null || budgetRaw === ""
        ? null
        : Number.isInteger(Number(budgetRaw)) &&
            Number(budgetRaw) >= 0 &&
            Number(budgetRaw) <= 10_000_000
          ? Number(budgetRaw)
          : NaN;
    const sourceId =
      typeof body.source_product_id === "string" && UUID.test(body.source_product_id)
        ? body.source_product_id
        : null;

    if (
      model === null ||
      size === null ||
      contact === null ||
      notes === null ||
      Number.isNaN(budget)
    ) {
      return json({ error: "INVALID" }, 400);
    }

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    if (await isRateLimited(ip)) return json({ error: "RATE_LIMITED" }, 429);

    // Photos first, under the request's id, so the row is written once.
    const id = crypto.randomUUID();
    const imagePaths: string[] = [];
    for (const [i, p] of photos.entries()) {
      const path = `${id}/${i}.${p.ext}`;
      const { error: upErr } = await supabase.storage
        .from(PHOTO_BUCKET)
        .upload(path, p.bytes, { contentType: p.type });
      if (upErr) throw upErr;
      imagePaths.push(path);
    }

    const { data: row, error } = await supabase
      .from("object_requests")
      .insert({
        id,
        image_paths: imagePaths,
        model,
        size: size || null,
        budget,
        contact,
        notes: notes || null,
        source_product_id: sourceId,
      })
      .select("id")
      .single();
    if (error) {
      if (imagePaths.length) await supabase.storage.from(PHOTO_BUCKET).remove(imagePaths);
      throw error;
    }

    let sourceLine = "";
    if (sourceId) {
      const { data: p } = await supabase
        .from("products")
        .select("name, slug")
        .eq("id", sourceId)
        .maybeSingle();
      if (p)
        sourceLine = `\nSIMILAR_TO: <a href="${SITE_URL}/product/${p.slug}">${escapeHtml(p.name)}</a>`;
    }

    const message =
      `<b>// REQUEST_OBJECT</b>\n\n` +
      `MODEL: <b>${escapeHtml(model)}</b>\n` +
      (size ? `SIZE: ${escapeHtml(size)}\n` : "") +
      (budget != null ? `BUDGET: ${budget.toLocaleString("en-US")} UAH\n` : "") +
      `CONTACT: ${escapeHtml(contact)}` +
      sourceLine +
      (notes ? `\n\nNOTES:\n${escapeHtml(notes)}` : "") +
      (photos.length ? `\nPHOTOS: ${photos.length} (below)` : "") +
      `\n\n<i>ID ${row.id.slice(0, 8)} / reply to the contact above</i>`;

    // The request is saved either way; a Telegram failure only gets logged.
    const tg = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: CHAT_ID,
        text: message,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });
    if (!tg.ok) console.error("request-object telegram error:", await tg.text());
    if (photos.length) {
      const sent = tg.ok ? await tg.json().catch(() => null) : null;
      await sendPhotos(photos, sent?.result?.message_id, `// ${model}`.slice(0, 200));
    }

    return json({ ok: true });
  } catch (err) {
    console.error("request-object error:", err);
    return json({ error: "INTERNAL" }, 500);
  }
});
