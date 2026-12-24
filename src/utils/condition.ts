// CONDITION scale (products.condition + condition_grade), set in admin.

export type ConditionCode = "DS" | "VNDS" | "USED";

export const CONDITIONS: Record<ConditionCode, { label: string; note: string }> = {
  DS: { label: "DEADSTOCK", note: "New, never worn" },
  VNDS: { label: "VERY NEAR DEADSTOCK", note: "Worn once or twice" },
  USED: { label: "USED", note: "Worn, graded 1–10" },
};

export function isConditionCode(v: unknown): v is ConditionCode {
  return v === "DS" || v === "VNDS" || v === "USED";
}

/** "DS" → "DS / DEADSTOCK"; "USED", 8 → "USED / 8/10"; unknown → undefined. */
export function formatCondition(
  condition: string | null | undefined,
  grade?: number | null
): string | undefined {
  if (!isConditionCode(condition)) return undefined;
  if (condition === "DS") return "DS / DEADSTOCK";
  const g = grade && grade >= 1 && grade <= 10 ? ` / ${grade}/10` : "";
  return condition === "VNDS" ? `VNDS${g || " / WORN 1–2×"}` : `USED${g}`;
}

/** VNDS or USED: worn at least once. DS and "not set" are not pre-owned. */
export function isPreOwned(condition: string | null | undefined): boolean {
  return condition === "VNDS" || condition === "USED";
}

/** Short tag for inventory cards: "USED 8/10", "VNDS 9/10", "VNDS". DS → undefined. */
export function conditionTag(
  condition: string | null | undefined,
  grade?: number | null
): string | undefined {
  if (!isPreOwned(condition)) return undefined;
  const g = grade && grade >= 1 && grade <= 10 ? ` ${grade}/10` : "";
  return `${condition}${g}`;
}

export interface WearNote {
  text: string;
  /** One of the object's real_images; the note links to it. */
  photo?: string;
}

/**
 * products.wear_notes is jsonb [{text, photo?}]. Anything malformed is dropped,
 * and a photo that is not among `realImages` is ignored (it was removed).
 */
export function parseWearNotes(raw: unknown, realImages: string[] = []): WearNote[] {
  if (!Array.isArray(raw)) return [];
  const out: WearNote[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { text, photo } = item as { text?: unknown; photo?: unknown };
    if (typeof text !== "string" || !text.trim()) continue;
    const note: WearNote = { text: text.trim() };
    if (typeof photo === "string" && realImages.includes(photo)) note.photo = photo;
    out.push(note);
  }
  return out;
}
