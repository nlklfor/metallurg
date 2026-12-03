import { getProductBySlug } from "@/api/products";
import type { ProductType } from "@/interfaces";
import { useCallback, useEffect, useState } from "react";

export const useProductDetails = (slug: string | undefined) => {
  const [product, setProduct] = useState<ProductType | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  /** Fetch again without the loading state (DECLASSIFIED drops at T-0). */
  const refetch = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    if (!slug) return;
    const quiet = version > 0;

    const fetchProduct = async () => {
      try {
        if (!quiet) setIsLoading(true);
        setError(null);
        const data = await getProductBySlug(slug);
        setProduct(data);
      } catch (err: unknown) {
        if (err instanceof Error) {
          setError(err.message);
        } else {
          setError("An unexpected error occurred");
        }
      } finally {
        setIsLoading(false);
      }
    };

    fetchProduct();
  }, [slug, version]);

  return { product, isLoading, error, refetch };
};
