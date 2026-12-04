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
