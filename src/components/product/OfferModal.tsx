import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { submitOffer, OfferRequestError, type OfferError, type OfferResult } from "@/api/offer";
import { telegramOfferLink } from "@/lib/constants/navigation";
import { DURATION, EASE_MTL } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { formatUAH } from "@/utils/price";
import { DEFAULT_OFFER_MAX_DISCOUNT, initialStepIndex, offerSteps } from "@/utils/offer";
import OfferPicker from "./OfferPicker";
import type { ProductType } from "@/interfaces";

// MAKE_OFFER (product page). The amount comes from the item's range
// (offerSteps); the offer edge function checks it again.

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const label = "eyebrow text-[10px] tracking-[0.15em] text-dim";
const input =
  "h-12 w-full border border-rule bg-paper px-3.5 text-[16px] tracking-[0.04em] placeholder:text-[#9CA3AF] focus:border-ink focus:outline-none disabled:opacity-50 lg:text-[14px]";

const ERRORS: Record<OfferError, string> = {
  VALIDATION_ERROR: "CHECK_THE_FIELDS",
  OFFERS_CLOSED: "OFFERS_CLOSED — this size is no longer open for offers",
  OFFER_TOO_HIGH: "BELOW_LISTED_PRICE_ONLY — at the listed price, just add it to your loadout",
  OFFER_OUT_OF_RANGE: "OUT_OF_RANGE — the range changed, reopen the page",
  OFFER_PENDING: "OFFER_PENDING — you already have an offer waiting on this object",
  NOT_FOUND: "OBJECT_NOT_FOUND",
  RATE_LIMITED: "TOO_MANY_OFFERS — try again tomorrow",
  INTERNAL: "OFFER_NOT_SENT — try again",
};

interface OfferModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: ProductType;
  /** Picked size, or "ONE_SIZE". */
  size: string;
}

export default function OfferModal({ isOpen, onClose, product, size }: OfferModalProps) {
  const steps = useMemo(
    () => offerSteps(product.price, product.offer_max_discount ?? DEFAULT_OFFER_MAX_DISCOUNT),
    [product.price, product.offer_max_discount]
  );
  const [stepIndex, setStepIndex] = useState(() => initialStepIndex(steps.length));
  const amount = steps[Math.min(stepIndex, steps.length - 1)] ?? 0;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [contact, setContact] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<OfferResult | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, busy, onClose]);

  const close = () => {
    if (busy) return;
    // A sent offer starts a fresh form next time.
    if (result) {
      setStepIndex(initialStepIndex(steps.length));
      setResult(null);
    }
    setError("");
    onClose();
  };

  const valid = amount > 0 && name.trim().length > 0 && EMAIL_REGEX.test(email.trim());
  const sizeText = size === "ONE_SIZE" ? null : size;

  const send = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    try {
      setResult(
        await submitOffer({
          product_id: product.id,
          size: sizeText,
          amount,
          name: name.trim(),
          email: email.trim(),
          ...(contact.trim() && { contact: contact.trim() }),
        })
      );
    } catch (err) {
      const code = err instanceof OfferRequestError ? err.code : "INTERNAL";
      setError(ERRORS[code] ?? ERRORS.INTERNAL);
    } finally {
      setBusy(false);
    }
  };

  const object = (
    <div className="flex items-center gap-3 border border-rule p-3">
      {product.image_url?.[0] && (
        <img
          src={product.image_url[0]}
          alt=""
          className="h-14 w-14 flex-shrink-0 bg-[#F3F4F6] object-cover"
        />
      )}
      <div className="flex min-w-0 flex-col gap-0.5 text-[12px]">
        <span className="truncate uppercase">
          {product.name}
          {sizeText && ` // ${product.category === "footwear" ? "EU " : ""}${sizeText}`}
        </span>
      </div>
    </div>
  );

  const form = (
    <div className={cn("flex flex-col gap-4", busy && "pointer-events-none opacity-35")}>
      {object}
      <OfferPicker
        steps={steps}
        index={Math.min(stepIndex, steps.length - 1)}
        onChange={setStepIndex}
        listPrice={product.price}
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="offer-name" className={label}>
          // NAME
        </label>
        <input
          id="offer-name"
          value={name}
          onChange={(e) => setName(e.target.value.slice(0, 100))}
          autoComplete="name"
          className={input}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="offer-email" className={label}>
          // EMAIL (THE ANSWER COMES HERE)
        </label>
        <input
          id="offer-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value.slice(0, 200))}
          autoComplete="email"
          className={input}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="offer-contact" className={label}>
          // TELEGRAM OR PHONE (OPTIONAL)
        </label>
        <input
          id="offer-contact"
          value={contact}
          onChange={(e) => setContact(e.target.value.slice(0, 100))}
          placeholder="@username"
          className={input}
        />
      </div>
      {error && (
        <p role="alert" className="text-[11px] tracking-[0.08em] text-status-error">
          // {error}
        </p>
      )}
      <button
        type="button"
        onClick={send}
        disabled={!valid || busy}
        className="flex h-14 w-full items-center justify-center bg-ink text-[13px] font-bold tracking-[0.15em] text-paper transition-colors hover:bg-[#222] disabled:cursor-not-allowed disabled:opacity-30"
      >
        {busy ? <span className="animate-pulse">TRANSMITTING…</span> : "SEND_OFFER →"}
      </button>
      <p className="text-[10px] leading-relaxed tracking-[0.12em] text-dim">
        IF ACCEPTED, THE OBJECT IS HELD FOR YOU FOR 48 H WITH A CHECKOUT LINK AT YOUR PRICE.
        DELIVERY IS ADDED AT CHECKOUT.
      </p>
    </div>
  );

  const sent = result?.status === "pending" && (
    <div className="flex flex-col gap-4">
      {object}
      <p className="flex gap-2.5 text-[12px]">
        <span className="text-[#15803D]">✓</span>OFFER_TRANSMITTED: {formatUAH(amount)}
      </p>
      <p className="text-[13px] leading-[1.7]">
        The answer comes to <span className="font-semibold">{email.trim()}</span>. If it&apos;s
        accepted you get a checkout link at your price.
      </p>
      <a
        href={telegramOfferLink(result.link_code)}
        target="_blank"
        rel="noreferrer"
        className="flex h-14 items-center justify-center bg-ink text-[12px] font-bold tracking-[0.15em] !text-paper transition-colors hover:bg-[#222]"
      >
        ALSO_GET_IT_IN_TELEGRAM →
      </a>
      <button
        type="button"
        onClick={close}
        className="h-11 text-[10px] tracking-[0.15em] text-dim underline underline-offset-4 hover:text-ink"
      >
        CLOSE
      </button>
    </div>
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[80] font-mono text-ink"
          role="dialog"
          aria-modal="true"
          aria-label="Make an offer"
        >
          <motion.div
            className="absolute inset-0 bg-ink/70 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: DURATION.page }}
            onClick={close}
          />
          <motion.div
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 40 }}
            transition={{ duration: DURATION.modal, ease: EASE_MTL }}
            className="absolute inset-x-0 bottom-0 flex max-h-[100dvh] flex-col border-t border-ink bg-paper lg:inset-auto lg:left-1/2 lg:top-16 lg:max-h-[calc(100vh-96px)] lg:w-[480px] lg:-translate-x-1/2 lg:border"
          >
            <div className="flex h-14 flex-shrink-0 items-center justify-between border-b border-ink px-4 lg:px-6">
              <span className="eyebrow">// MAKE_OFFER</span>
              <button
                type="button"
                onClick={close}
                disabled={busy}
                className="h-11 text-[11px] tracking-[0.15em] hover:text-dim disabled:text-[#D1D5DB]"
              >
                [ESC]
              </button>
            </div>
            <div
              className="overflow-y-auto px-4 pt-4 lg:px-6 lg:pb-6 lg:pt-5"
              style={{ paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}
            >
              {sent || form}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
