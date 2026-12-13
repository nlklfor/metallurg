import supabase from "@/lib/supabase";
import { EDGE_FUNCTIONS_BASE_URL } from "@/lib/constants/order";
import type { ReviewFormData, ReviewWithOrderItems } from "@/interfaces/review";
import { shrinkImage } from "@/utils/image";

const SUBMIT_URL = `${EDGE_FUNCTIONS_BASE_URL}/submit-review`;

/** Error codes returned by the submit-review edge function. */
export type ReviewError =
  | "INVALID"
  | "NOT_FOUND"
  | "NOT_DELIVERED"
  | "ALREADY_REVIEWED"
  | "RATE_LIMITED"
  | "INTERNAL";

export class ReviewSubmitError extends Error {
  code: ReviewError;
  constructor(code: ReviewError) {
    super(code);
    this.code = code;
  }
}

export async function getAllReviews(): Promise<ReviewWithOrderItems[]> {
  const { data, error } = await supabase
    .from("reviews_with_order_items")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);

  return (data ?? []) as ReviewWithOrderItems[];
}

async function readError(res: Response): Promise<ReviewSubmitError> {
  const body = (await res.json().catch(() => null)) as { error?: ReviewError } | null;
  return new ReviewSubmitError(body?.error ?? "INTERNAL");
}

/** Whether this order already has a field report. */
export async function isOrderReviewed(orderNumber: string): Promise<boolean> {
  const res = await fetch(SUBMIT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ order_number: orderNumber, check: true }),
  });
  if (!res.ok) throw await readError(res);
  const data = (await res.json()) as { reviewed: boolean };
  return data.reviewed;
}

/**
 * Send a field report. Photos are shrunk to ≤1600 px JPEGs first (keeps the
 * upload small and drops EXIF location data); the server checks the order,
 * sets the author and date, and stores the photos.
 */
export async function submitReview(review: ReviewFormData, images: File[]): Promise<void> {
  const form = new FormData();
  form.append("order_number", review.order_number);
  form.append("rating", String(review.rating));
  form.append("body", review.body);
  for (const [i, file] of images.entries()) {
    form.append("photos", await shrinkImage(file), `photo-${i}.jpg`);
  }
  const res = await fetch(SUBMIT_URL, { method: "POST", body: form });
  if (!res.ok) throw await readError(res);
}
