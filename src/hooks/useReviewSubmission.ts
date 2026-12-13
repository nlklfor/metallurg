import { useState, useEffect, useCallback } from "react";
import { submitReview, isOrderReviewed, ReviewSubmitError } from "@/api/reviews";
import type { ReviewFormData } from "@/interfaces/review";

interface UseReviewSubmissionParams {
  isOpen: boolean;
  orderNumber: string;
}

export function useReviewSubmission({ isOpen, orderNumber }: UseReviewSubmissionParams) {
  const [isChecking, setIsChecking] = useState(false);
  const [isAlreadyReviewed, setIsAlreadyReviewed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !orderNumber) return;

    const check = async () => {
      setIsChecking(true);
      try {
        setIsAlreadyReviewed(await isOrderReviewed(orderNumber));
      } catch {
        setError("Failed to check review status.");
      } finally {
        setIsChecking(false);
      }
    };

    check();
  }, [isOpen, orderNumber]);

  const submit = useCallback(async (formData: ReviewFormData, images: File[]) => {
    setIsSubmitting(true);
    setError(null);

    try {
      await submitReview(formData, images);
      setIsSubmitting(false);
      return true;
    } catch (err) {
      console.error("Review submission failed:", err);
      const code = err instanceof ReviewSubmitError ? err.code : null;
      // Another report landed first: show the "already has a report" view.
      if (code === "ALREADY_REVIEWED") setIsAlreadyReviewed(true);
      setError(
        code === "RATE_LIMITED"
          ? "Too many attempts. Please try again in a few minutes."
          : "Something went wrong submitting your report. Please try again."
      );
      setIsSubmitting(false);
      throw err;
    }
  }, []);

  const reset = useCallback(() => {
    setIsAlreadyReviewed(false);
    setIsChecking(false);
    setError(null);
    setIsSubmitting(false);
  }, []);

  return { isChecking, isAlreadyReviewed, isSubmitting, error, submit, reset };
}
