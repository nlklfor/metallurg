import type { ProductType } from "@/interfaces";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { formatUAH } from "@/utils/price";
import { availableSizes, compareSizes } from "@/utils/filterUtils";
import { dropTime, formatCountdown, isClassified, redact } from "@/utils/drop";
import { useNow } from "@/hooks/useNow";
import CipherField from "@/components/product/CipherField";
import { DROP_SLUG_PREFIX } from "@/api/products";
import { conditionTag } from "@/utils/condition";

interface ProductItemProps {
  product: ProductType;
  variant?: "light" | "dark";
}

// Inventory card (design file: Inventory-D / Inventory-M, Components).
// Kept quiet on purpose: photo, small status tags, name, price. Sizes appear
// only on hover (desktop) in the black SIZES strip. Sold-out objects are
// ARCHIVED: stamped, greyed, not clickable.
export default function ProductItem({ product, variant = "light" }: ProductItemProps) {
  const now = useNow(isClassified(product.drop_at));
  // A placeholder (drop-<id>) stays redacted even after T-0: the real data is
  // only fetched on the product page.
  if (isClassified(product.drop_at, now) || product.slug.startsWith(DROP_SLUG_PREFIX)) {
    return <ClassifiedCard product={product} variant={variant} now={now} />;
  }
  return <OpenCard product={product} variant={variant} />;
}

/** DECLASSIFIED drop, before T-0: redacted photo and name, countdown instead of the price. */
function ClassifiedCard({ product, variant, now }: ProductItemProps & { now: number }) {
  const isDark = variant === "dark";
  const left = (dropTime(product.drop_at) ?? now) - now;
  return (
    <Link
      to={`/product/${product.slug}`}
      aria-label={`Classified object, declassified in ${formatCountdown(left)}`}
      className="block h-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
    >
      <article
        className={cn(
          "flex h-full flex-col border transition-colors duration-200 ease-mtl",
          isDark
            ? "border-rule-dark text-paper hover:border-paper"
            : "border-rule text-ink hover:border-ink"
        )}
      >
        <CipherField className="aspect-square" cell={13} />
        <div
          className={cn(
            "flex flex-1 flex-col gap-1.5 border-t p-2.5 sm:gap-2 sm:px-4 sm:py-3.5",
            isDark ? "border-rule-dark" : "border-rule"
          )}
        >
          <h3 className="line-clamp-2 break-all text-[12px] font-bold leading-tight tracking-[0.04em] text-rule sm:text-[14px]">
            <span className="sr-only">Classified object</span>
            <span aria-hidden="true">{redact(product.name.slice(0, 32))}</span>
          </h3>
          {left > 0 ? (
            <span className="mt-auto flex items-baseline gap-1.5 text-[12px] font-semibold tabular-nums sm:text-[14px]">
              <span className="text-[10px] font-normal tracking-[0.15em] text-dim">T-</span>
              {formatCountdown(left)}
            </span>
          ) : (
            <span className="mt-auto text-[12px] font-semibold tracking-[0.12em] text-[#15803D] sm:text-[13px]">
              DECLASSIFIED →
            </span>
          )}
        </div>
      </article>
    </Link>
  );
}

function OpenCard({ product, variant = "light" }: ProductItemProps) {
  const isDark = variant === "dark";
  const isArchived = product.stock_status === "out_of_stock";
  const isPreOrder = product.stock_status === "pre_order";
  const sizes = availableSizes(product).sort(compareSizes);
  const secondImage = product.image_url[1];
  // PRE_OWNED objects say so on the card: "USED 8/10", "VNDS 9/10".
  const worn = conditionTag(product.condition, product.condition_grade);

  const card = (
    <article
      className={cn(
        "group/card flex h-full flex-col border transition-colors duration-200 ease-mtl",
        isDark
          ? "border-rule-dark bg-transparent text-paper hover:border-paper"
          : "border-rule bg-transparent text-ink",
        !isDark && !isArchived && "hover:border-ink"
      )}
    >
      <div className="relative aspect-square overflow-hidden">
        <img
          src={product.image_url[0]}
          alt={product.name}
          loading="lazy"
          className={cn(
            "absolute inset-0 h-full w-full object-contain p-[6%] transition-opacity duration-200 ease-mtl",
            secondImage && !isArchived && "md:group-hover/card:opacity-0",
            isArchived && "opacity-40 grayscale"
          )}
        />
        {secondImage && !isArchived && (
          <img
            src={secondImage}
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="absolute inset-0 hidden h-full w-full object-contain p-[6%] opacity-0 transition-opacity duration-200 ease-mtl md:block md:group-hover/card:opacity-100"
          />
        )}

        <div className="absolute left-1.5 top-1.5 z-10 flex flex-wrap gap-1.5 sm:left-2.5 sm:top-2.5">
          {isPreOrder && (
            <span className="bg-paper/90 px-1.5 py-0.5 text-[10px] tracking-[0.12em] text-[#1D4ED8]">
              PRE_ORDER
            </span>
          )}
          {worn && (
            <span
              className={cn(
                "px-1.5 py-0.5 text-[10px] tracking-[0.12em]",
                isDark ? "bg-paper text-ink" : "bg-ink text-paper"
              )}
            >
              {worn}
            </span>
          )}
          {product.is_new && !isArchived && (
            <span className="bg-paper/90 px-1.5 py-0.5 text-[10px] tracking-[0.12em] text-ink">
              NEW
            </span>
          )}
        </div>

        {isArchived && (
          <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-[11px] font-bold tracking-[0.15em] text-ink sm:text-[13px]">
            [ ARCHIVED ]
          </span>
        )}

        {!isArchived && sizes.length > 0 && (
          <div className="absolute inset-x-0 bottom-0 hidden translate-y-full items-center gap-3.5 bg-ink px-3 py-2.5 text-[12px] text-paper transition-transform duration-200 ease-mtl md:flex md:group-hover/card:translate-y-0">
            <span className="text-[10px] tracking-[0.15em] text-dim-dark">SIZES</span>
            {sizes.map((s) => (
              <span key={s}>{s}</span>
            ))}
          </div>
        )}
      </div>

      <div
        className={cn(
          "flex flex-1 flex-col gap-1.5 border-t p-2.5 sm:gap-2 sm:px-4 sm:py-3.5",
          isDark ? "border-rule-dark" : "border-rule",
          isArchived && "text-dim"
        )}
      >
        <h3 className="display line-clamp-3 text-[14px] leading-[1.02] sm:text-[18px] sm:leading-none">
          {product.name}
        </h3>
        <span
          className={cn(
            "mt-auto text-[12px] font-semibold sm:text-[14px]",
            isArchived && "font-normal line-through"
          )}
        >
          {formatUAH(product.price)}
        </span>
      </div>
    </article>
  );

  if (isArchived) {
    return (
      <div aria-label={`${product.name}, archived`} className="h-full cursor-not-allowed">
        {card}
      </div>
    );
  }

  return (
    <Link
      to={`/product/${product.slug}`}
      className="block h-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
    >
      {card}
    </Link>
  );
}
