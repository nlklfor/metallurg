import { useEffect } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import Breadcrumbs from "@/components/layout/Breadcrumbs";
import Redacted from "@/components/product/Redacted";
import Seo from "@/components/seo/Seo";
import { EASE_MTL } from "@/lib/motion";
import { formatCountdown, formatDropStamp, notifyMeUrl, redact } from "@/utils/drop";
import type { ProductType } from "@/interfaces";

// DECLASSIFIED drop page (product page before T-0). Photo behind redaction
// bars, name blacked out, countdown, NOTIFY_ME through the Telegram bot.
// At T-0 `revealing` plays the reveal, then the parent shows the real page.

const REVEAL_MS = 1700;

export default function ClassifiedObject({
  product,
  msLeft,
  revealing,
  onRevealed,
}: {
  product: ProductType;
  msLeft: number;
  revealing: boolean;
  onRevealed: () => void;
}) {
  useEffect(() => {
    if (!revealing) return;
    const id = setTimeout(onRevealed, REVEAL_MS);
    return () => clearTimeout(id);
  }, [revealing, onRevealed]);

  const category = product.category ? product.category.toUpperCase() : "OBJECT";

  return (
    <>
      <Seo
        title="Classified object — METALLURG™"
        description={`Declassified ${formatDropStamp(product.drop_at!)} (Kyiv). Get a Telegram alert at T-0.`}
        index={false}
      />
      <div className="px-4 py-3 sm:px-8 sm:py-5 md:px-12">
        <Breadcrumbs
          variant="dark"
          items={[
            { label: "Home", href: "/" },
            { label: "Inventory", href: "/inventory" },
            { label: "CLASSIFIED_OBJECT" },
          ]}
        />
      </div>

      <div className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-8 px-4 pb-16 sm:px-8 md:px-12 lg:grid-cols-2 lg:gap-16 lg:pb-24">
        <div className="relative lg:sticky lg:top-[88px] lg:self-start">
          <Redacted
            src={product.image_url?.[0]}
            alt={product.name}
            revealing={revealing}
            className="aspect-square border border-rule-dark"
          />
          <AnimatePresence>
            {revealing && (
              <motion.div
                aria-hidden="true"
                initial={{ opacity: 0.9 }}
                animate={{ opacity: 0 }}
                transition={{ duration: 0.5, ease: "easeOut" }}
                className="pointer-events-none absolute inset-0 bg-paper mix-blend-difference"
              />
            )}
          </AnimatePresence>
        </div>

        <section className="flex flex-col gap-6" aria-live="polite">
          <div className="flex items-center justify-between text-[10px] tracking-[0.15em] text-dim-dark">
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={
                  revealing
                    ? "h-1.5 w-1.5 bg-status-ok"
                    : "h-1.5 w-1.5 animate-pulse bg-status-error"
                }
              />
              {revealing ? "OBJECT_STATUS: DECLASSIFIED" : "OBJECT_STATUS: CLASSIFIED"}
            </span>
            <span>{category}</span>
          </div>

          <h1 className="break-all text-[22px] font-bold leading-tight tracking-[0.04em] text-[#1F2937] sm:text-[28px]">
            <span className="sr-only">Classified object</span>
            <span aria-hidden="true">{redact(product.name.slice(0, 40))}</span>
          </h1>

          <div className="flex flex-col gap-2 border-y border-rule-dark py-6">
            <span className="text-[10px] tracking-[0.15em] text-dim-dark">
              {revealing ? "// T-0" : "// DECLASSIFIED_IN"}
            </span>
            <motion.span
              key={revealing ? "zero" : "count"}
              initial={revealing ? { opacity: 0, x: -6 } : false}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.3, ease: EASE_MTL }}
              className="text-[40px] font-bold leading-none tabular-nums sm:text-[56px]"
            >
              {revealing ? "DECLASSIFIED" : formatCountdown(msLeft)}
            </motion.span>
            <span className="text-[11px] tracking-[0.15em] text-dim-dark">
              DROP: {formatDropStamp(product.drop_at!)} KYIV
            </span>
          </div>

          <p className="text-[12px] leading-relaxed text-[#D1D5DB] lg:text-[13px]">
            Price, sizes and the object itself unlock at T-0. First come, first served.
          </p>

          <div className="flex flex-col gap-2">
            <a
              href={notifyMeUrl(product.id)}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex h-14 items-center justify-between bg-paper px-[22px] text-[12px] font-bold tracking-[0.15em] !text-ink transition-colors hover:bg-[#E5E7EB] lg:h-[60px] lg:text-[13px]"
            >
              <span>NOTIFY_ME // TELEGRAM</span>
              <span className="transition-transform duration-200 group-hover:translate-x-1">→</span>
            </a>
            <Link
              to="/inventory"
              className="flex h-12 items-center justify-center text-[11px] tracking-[0.15em] !text-dim-dark hover:!text-paper"
            >
              [ BACK_TO_INVENTORY ]
            </Link>
          </div>
        </section>
      </div>
    </>
  );
}
