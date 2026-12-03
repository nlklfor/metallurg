import { motion, AnimatePresence } from "motion/react";
import { useEffect, useState, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useDebounce } from "@/hooks/useDebounce";
import { getProducts } from "@/api/products";
import { useCurrencyStore, formatPrice } from "@/stores/useCurrencyStore";
import type { ProductType } from "@/interfaces";
import { isClassified } from "@/utils/drop";

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function SearchModal({ isOpen, onClose }: SearchModalProps) {
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<ProductType[]>([]);
  const [hasFetched, setHasFetched] = useState(false);
  const debouncedQuery = useDebounce(query, 300);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const currency = useCurrencyStore((state) => state.currency);

  const isLoading = isOpen && !hasFetched;

  useEffect(() => {
    if (!isOpen) return;
    if (hasFetched) return;

    getProducts()
      .then((data) => {
        setProducts(data ?? []);
        setHasFetched(true);
      })
      .catch(() => setProducts([]));
  }, [isOpen, hasFetched]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  const handleClose = useCallback(() => {
    setQuery("");
    onClose();
  }, [onClose]);

  const handleSelect = useCallback(
    (product: ProductType) => {
      onClose();
      navigate(`/product/${product.slug}`);
    },
    [onClose, navigate]
  );

  const filtered =
    debouncedQuery.trim().length > 0
      ? products.filter((p) => {
          if (isClassified(p.drop_at)) return false; // drops stay hidden until T-0
          const q = debouncedQuery.toLowerCase();
          return (
            p.name.toLowerCase().includes(q) ||
            p.description?.toLowerCase().includes(q) ||
            p.materials?.toLowerCase().includes(q) ||
            p.sku?.toLowerCase().includes(q)
          );
        })
      : [];

  const showResults = debouncedQuery.trim().length > 0;

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="search-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={handleClose}
            className="fixed inset-0 bg-black/80 z-40 backdrop-blur-sm"
          />

          <motion.div
            key="search-panel"
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            className="fixed top-0 left-0 right-0 z-50 bg-black border-b border-white/10"
          >
            <div className="max-w-4xl mx-auto px-8 py-6">
              <div className="flex items-center justify-between mb-6">
                <span className="text-[10px] text-gray-500 uppercase tracking-[0.15em]">
                  // search_catalog
                </span>
                <button
                  onClick={handleClose}
                  className="text-[10px] text-gray-500 hover:text-white transition-colors tracking-widest"
                >
                  [ESC]
                </button>
              </div>

              <div className="relative border-b border-white/20 pb-4">
                <span className="absolute left-0 top-1/2 -translate-y-1/2 text-gray-500 text-sm">
                  {">"}
                </span>
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="ENTER_QUERY..."
                  className="w-full bg-transparent text-white text-xl font-bold uppercase tracking-wider pl-6 focus:outline-none placeholder:text-gray-600"
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>

              {showResults && (
                <div className="mt-6 max-h-[60vh] overflow-y-auto scrollbar-none">
                  {isLoading ? (
                    // Same rows as the results list: photo, name + SKU, price.
                    <div aria-busy="true" aria-label="Loading results">
                      <p className="mb-4 text-[10px] uppercase tracking-[0.15em] text-gray-600">
                        // searching<span className="animate-blink-cursor">█</span>
                      </p>
                      <div className="space-y-1">
                        {[0, 1, 2].map((i) => (
                          <div key={i} className="flex items-center gap-4 px-4 py-3">
                            <div className="h-12 w-12 flex-shrink-0 animate-[pulse_1.2s_ease-in-out_infinite] bg-white/10" />
                            <div className="flex min-w-0 flex-1 flex-col gap-2">
                              <div className="h-3.5 w-3/5 bg-white/10" />
                              <div className="h-2.5 w-1/4 bg-white/5" />
                            </div>
                            <div className="h-3.5 w-20 flex-shrink-0 bg-white/10" />
                            <span className="w-3" />
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : filtered.length === 0 ? (
                    <div className="py-8 text-center">
                      <p className="text-[10px] text-gray-500 uppercase tracking-[0.15em]">
                        // no_results_found
                      </p>
                      <p className="text-[10px] text-gray-600 tracking-[0.15em] mt-1">
                        QUERY: "{debouncedQuery}" — 0 MATCHES
                      </p>
                    </div>
                  ) : (
                    <>
                      <p className="text-[10px] text-gray-600 uppercase tracking-[0.15em] mb-4">
                        // {filtered.length} result{filtered.length !== 1 ? "s" : ""}
                      </p>
                      <div className="space-y-1">
                        {filtered.map((product) => (
                          <button
                            key={product.id}
                            onClick={() => handleSelect(product)}
                            className="w-full flex items-center gap-4 px-4 py-3 hover:bg-white/5 transition-colors group text-left"
                          >
                            <img
                              src={product.image_url[0]}
                              alt={product.name}
                              className={`w-12 h-12 object-cover flex-shrink-0 ${
                                product.stock_status === "out_of_stock"
                                  ? "grayscale opacity-40"
                                  : ""
                              }`}
                            />

                            <div className="flex-1 min-w-0">
                              <p
                                className="text-white text-sm uppercase tracking-wide truncate group-hover:text-gray-200"
                                style={{ fontFamily: "'Archivo Black', sans-serif" }}
                              >
                                {product.name}
                              </p>
                              <p className="text-[10px] text-gray-500 tracking-[0.15em] mt-0.5">
                                {product.sku
                                  ? `SKU_${product.sku}`
                                  : product.materials && `// ${product.materials}`}
                              </p>
                            </div>

                            <div className="flex-shrink-0 text-right">
                              <p className="text-sm text-white font-bold tabular-nums">
                                {formatPrice(product.price, currency)}
                              </p>
                              {product.stock_status === "out_of_stock" && (
                                <p className="text-[10px] text-red-400 uppercase tracking-[0.15em]">
                                  OUT_OF_STOCK
                                </p>
                              )}
                            </div>

                            <span className="text-gray-600 group-hover:text-white group-hover:translate-x-1 transition-all text-sm">
                              →
                            </span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {!showResults && (
                <div className="mt-6 py-4">
                  <p className="text-[10px] text-gray-600 uppercase tracking-[0.15em]">
                    // search by name, material, description or sku
                  </p>
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
