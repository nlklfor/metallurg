// DECLASSIFIED drops: a product with `drop_at` in the future is CLASSIFIED.
// The site hides it behind redaction bars with a countdown; at drop time the
// bars come off and it becomes a normal product. create-order refuses
// classified products server-side, so this is presentation only.

export const BOT_USERNAME = "metallurgTm_bot";

export function dropTime(dropAt: string | null | undefined): number | null {
  if (!dropAt) return null;
  const t = Date.parse(dropAt);
  return Number.isNaN(t) ? null : t;
}

export function isClassified(dropAt: string | null | undefined, now: number = Date.now()): boolean {
  const t = dropTime(dropAt);
  return t !== null && t > now;
}

/** 93_784_000 ms → "01D 02:03:04"; under a day → "02:03:04". */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  const clock = `${pad(h)}:${pad(m)}:${pad(s)}`;
  return d > 0 ? `${pad(d)}D ${clock}` : clock;
}

/** "Air Jordan 4" → "███ ██████ █": same shape, no letters. */
export function redact(text: string): string {
  return text.replace(/[^\s]/g, "█");
}

/** Telegram deep link that arms NOTIFY_ME for this product in the bot. */
export function notifyMeUrl(productId: string): string {
  return `https://t.me/${BOT_USERNAME}?start=drop_${productId.replace(/-/g, "")}`;
}

/** "2026-12-05T18:00:00Z" → "05.12 / 20:00" in Kyiv time. */
export function formatDropStamp(dropAt: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Kyiv",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(dropAt));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")}.${get("month")} / ${get("hour")}:${get("minute")}`;
}
