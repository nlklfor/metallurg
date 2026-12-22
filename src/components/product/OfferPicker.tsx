import { useRef } from "react";
import { cn } from "@/lib/utils";
import { formatUAH } from "@/utils/price";
import { OFFER_STEP, offerReaction, type OfferReaction } from "@/utils/offer";

// MAKE_OFFER amount picker: one bar per 50 UAH step of the item's range
// (offerSteps()), lowest on the left. Tap or drag the bars, use −/+, or the
// arrow keys. The picked bar is tallest; it and everything above it are ink.

const REACTION_TEXT: Record<OfferReaction, string> = {
  STRONG_OFFER: "close to the listed price. good chance",
  FAIR_OFFER: "a fair ask. worth a try",
  LOW_BALL: "bottom of the range. may be declined",
};

interface OfferPickerProps {
  steps: number[];
  index: number;
  onChange: (index: number) => void;
  listPrice: number;
}

export default function OfferPicker({ steps, index, onChange, listPrice }: OfferPickerProps) {
  const barsRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const last = steps.length - 1;
  const amount = steps[index];
  const reaction = offerReaction(index, steps.length);
  const clamp = (i: number) => Math.max(0, Math.min(last, i));

  const indexAt = (clientX: number) => {
    const el = barsRef.current;
    if (!el) return index;
    const r = el.getBoundingClientRect();
    return clamp(Math.floor(((clientX - r.left) / r.width) * steps.length));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col items-center gap-1 pt-1">
        <span className="text-[11px] tracking-[0.12em] text-dim">
          LISTED <span className="line-through">{formatUAH(listPrice)}</span>
        </span>
        <span className="display text-[40px] leading-none tabular-nums" aria-live="polite">
          {formatUAH(amount)}
        </span>
        <span
          className={cn(
            "mt-1 text-[10px] tracking-[0.15em]",
            reaction === "LOW_BALL" ? "text-status-error" : "text-ink"
          )}
        >
          // {reaction}
        </span>
        <span className="text-[10px] tracking-[0.12em] text-dim">{REACTION_TEXT[reaction]}</span>
      </div>

      <div className="border border-rule">
        <div
          ref={barsRef}
          role="slider"
          tabIndex={0}
          aria-label="Your offer"
          aria-valuemin={steps[0]}
          aria-valuemax={steps[last]}
          aria-valuenow={amount}
          aria-valuetext={formatUAH(amount)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowDown") onChange(clamp(index - 1));
            else if (e.key === "ArrowRight" || e.key === "ArrowUp") onChange(clamp(index + 1));
            else if (e.key === "Home") onChange(0);
            else if (e.key === "End") onChange(last);
            else return;
            e.preventDefault();
          }}
          onPointerDown={(e) => {
            dragging.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            onChange(indexAt(e.clientX));
          }}
          onPointerMove={(e) => {
            if (dragging.current) onChange(indexAt(e.clientX));
          }}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
          className="flex h-[104px] cursor-pointer touch-none select-none items-center px-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-ink"
        >
          {steps.map((a, i) => {
            const d = Math.abs(i - index);
            return (
              <div key={a} className="flex h-full flex-1 items-center justify-center">
                <span
                  className={cn(
                    "block w-[3px] transition-[height,background-color] duration-150",
                    i >= index ? "bg-ink" : "bg-[#D1D5DB]"
                  )}
                  style={{ height: `${Math.max(18, 84 - d * 13)}%` }}
                />
              </div>
            );
          })}
        </div>
        <div className="flex items-center justify-between border-t border-rule px-3 py-2">
          <button
            type="button"
            onClick={() => onChange(clamp(index - 1))}
            disabled={index === 0}
            className="h-10 min-w-[64px] border border-ink px-3 text-[11px] font-bold tracking-[0.1em] transition-colors hover:bg-ink hover:text-paper disabled:border-rule disabled:text-[#D1D5DB] disabled:hover:bg-transparent"
          >
            −{OFFER_STEP}
          </button>
          <span className="text-[10px] tracking-[0.15em] text-dim">STEP {OFFER_STEP} UAH</span>
          <button
            type="button"
            onClick={() => onChange(clamp(index + 1))}
            disabled={index === last}
            className="h-10 min-w-[64px] border border-ink px-3 text-[11px] font-bold tracking-[0.1em] transition-colors hover:bg-ink hover:text-paper disabled:border-rule disabled:text-[#D1D5DB] disabled:hover:bg-transparent"
          >
            +{OFFER_STEP}
          </button>
        </div>
      </div>
    </div>
  );
}
