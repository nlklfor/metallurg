import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders as buildCors } from "../_shared/cors.ts";

// Field reports (reviews). The only way to write one: the reviews table and
// the review-images bucket take no writes from the browser.
//
// The order number is the proof, the same one track-order asks for. The order
// must be delivered (status completed) and may have one report. The author
// name and the date come from the server, photos are checked by their bytes.
//
// POST JSON { order_number, check: true }       → { reviewed: boolean }
// POST multipart: order_number, rating, body,
//      photos (0–3, shrunk in the browser)       → { ok: true }
// Errors: INVALID 400 · NOT_FOUND 404 · NOT_DELIVERED 403 ·
//         ALREADY_REVIEWED 409 · RATE_LIMITED 429 · INTERNAL 500

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

const CORS_ALLOW_HEADERS = "authorization, x-client-info, apikey, content-type";
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_IP = 10; // checks + submits per IP per window
// Wrong order numbers from everyone together. Caps guessing even if the IP
// header can be faked: 32^6 possible numbers, so this many tries per 10 min
// would take years to hit a real one.
const MAX_MISSES_GLOBAL = 100;
const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // = review-images bucket limit
const MAX_BODY = 1000;
const PHOTO_BUCKET = "review-images";
const ORDER_NUMBER = /^(?:MTL-)?([A-Z0-9]{6})$/;

type Photo = { bytes: Uint8Array<ArrayBuffer>; type: string; ext: string };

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

const logAttempt = (identifier: string, source: string) =>
  supabase.from("lookup_attempts").insert({ identifier, source });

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
    for (const key of ["order_number", "rating", "body"]) {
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

Deno.serve(async (req: Request) => {
  const cors = buildCors(req, CORS_ALLOW_HEADERS);
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...cors, "Content-Type": "application/json" },
    });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  const uploaded: string[] = [];
  try {
    const parsed = await readBody(req);
    if (!parsed) return json({ error: "INVALID" }, 400);
    const { body, photos } = parsed;

    const m =
      typeof body.order_number === "string"
        ? body.order_number.trim().toUpperCase().match(ORDER_NUMBER)
        : null;
    if (!m) return json({ error: "INVALID" }, 400);
    const orderNumber = `MTL-${m[1]}`;
    const isCheck = body.check === true;

    let rating = 0;
    let text: string | null = null;
    if (!isCheck) {
      rating = Number(body.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return json({ error: "INVALID" }, 400);
      }
      const raw = typeof body.body === "string" ? body.body.trim() : "";
      if (raw.length > MAX_BODY) return json({ error: "INVALID" }, 400);
      text = raw || null;
    }

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    if ((await countAttempts(ip, "submit-review")) >= MAX_PER_IP) {
      return json({ error: "RATE_LIMITED" }, 429);
    }
    if ((await countAttempts("*", "submit-review-miss")) >= MAX_MISSES_GLOBAL) {
      return json({ error: "RATE_LIMITED" }, 429);
    }
    await logAttempt(ip, "submit-review");

    const { data: order } = await supabase
      .from("orders")
      .select("id, customer_name, status")
      .eq("order_number", orderNumber)
      .maybeSingle();
    if (!order) {
      await logAttempt("*", "submit-review-miss");
      return json({ error: "NOT_FOUND" }, 404);
    }

    const { count: existing } = await supabase
      .from("reviews")
      .select("id", { count: "exact", head: true })
      .eq("order_id", order.id);
    if (isCheck) return json({ reviewed: (existing ?? 0) > 0 });

    if (order.status !== "completed") return json({ error: "NOT_DELIVERED" }, 403);
    if ((existing ?? 0) > 0) return json({ error: "ALREADY_REVIEWED" }, 409);

    const imageUrls: string[] = [];
    for (const p of photos) {
      const path = `${order.id}/${crypto.randomUUID()}.${p.ext}`;
      const { error: upErr } = await supabase.storage
        .from(PHOTO_BUCKET)
        .upload(path, p.bytes, { contentType: p.type });
      if (upErr) throw upErr;
      uploaded.push(path);
      imageUrls.push(supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl);
    }

    const author = (order.customer_name ?? "").trim().slice(0, 100) || "RESIDENT";
    const { error } = await supabase.from("reviews").insert({
      order_id: order.id,
      author_name: author,
      rating,
      body: text,
      image_urls: imageUrls,
    });
    if (error) {
      if (uploaded.length) await supabase.storage.from(PHOTO_BUCKET).remove(uploaded);
      // 23505 = the unique index on order_id: a second report raced the first.
      if (error.code === "23505") return json({ error: "ALREADY_REVIEWED" }, 409);
      throw error;
    }

    return json({ ok: true });
  } catch (err) {
    console.error("submit-review error:", err);
    if (uploaded.length)
      await supabase.storage
        .from(PHOTO_BUCKET)
        .remove(uploaded)
        .catch(() => {});
    return json({ error: "INTERNAL" }, 500);
  }
});
