import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Footer, Navbar } from "@/components";
import Seo from "@/components/seo/Seo";
import { getOffer, OfferRequestError } from "@/api/offer";
import { useNow } from "@/hooks/useNow";
import { OFFER_META } from "@/lib/seo";
import { formatUAH } from "@/utils/price";
import { holdLeft, offerCartItem, type AcceptedOffer } from "@/utils/offer";

const CheckoutModal = lazy(() => import("@/components/checkout/CheckoutModal"));

// /offer/:token — the link from the "offer accepted" email / bot message.
// Shows the held object at the offered price and opens checkout for it.
// The token is checked again by create-order and create_order().

const TOKEN = /^[0-9a-f]{48}$/;

type Load =
  | { state: "loading" }
  | { state: "missing" }
  | { state: "error" }
  | { state: "ready"; offer: AcceptedOffer };

export default function OfferCheckout() {
  const { token = "" } = useParams();
  const valid = TOKEN.test(token);
  const [load, setLoad] = useState<Load>(valid ? { state: "loading" } : { state: "missing" });
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  const fetchOffer = useCallback(() => {
    if (!valid) return;
    getOffer(token)
      .then((offer) => setLoad({ state: "ready", offer }))
      .catch((err) =>
        setLoad({
          state: err instanceof OfferRequestError && err.code === "NOT_FOUND" ? "missing" : "error",
        })
      );
  }, [token, valid]);

  useEffect(() => {
    fetchOffer();
  }, [fetchOffer]);

  const offer = load.state === "ready" ? load.offer : null;
  const active = offer?.status === "accepted";
  const now = useNow(active, 30_000);
  const left = active ? holdLeft(offer.expires_at, now) : null;
  const status = active && !left ? "expired" : offer?.status;

  const checkoutOffer = useMemo(
    () =>
      offer
        ? { token, item: offerCartItem(offer), name: offer.customer_name, email: offer.email }
        : undefined,
    [offer, token]
  );

  const sizeText =
    offer?.size && `${offer.product.category === "footwear" ? "EU " : ""}${offer.size}`;

  let body: React.ReactNode;
  if (load.state === "loading") {
    body = <p className="animate-pulse text-[12px] tracking-[0.15em] text-dim">LOADING_OFFER…</p>;
  } else if (load.state !== "ready" || !offer) {
    body = (
      <div className="flex flex-col gap-3 border border-ink p-5 lg:p-6">
        <span className="eyebrow text-[10px] text-status-error">
          {load.state === "error" ? "// CONNECTION_ERROR" : "// OFFER_NOT_FOUND"}
        </span>
        <p className="text-[13px] leading-relaxed">
          {load.state === "error"
            ? "Couldn't load the offer. Try again in a minute."
            : "This link doesn't open an offer. Use the link from your email."}
        </p>
        <Link
          to="/inventory"
          className="flex h-10 items-center text-[11px] tracking-[0.15em] underline underline-offset-[5px]"
        >
          BACK_TO_INVENTORY
        </Link>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col gap-5">
        <div className="flex gap-4 border border-ink p-4 lg:gap-6 lg:p-6">
          {offer.product.image && (
            <img
              src={offer.product.image}
              alt={offer.product.name}
              className="h-28 w-28 flex-shrink-0 bg-[#F3F4F6] object-cover lg:h-40 lg:w-40"
            />
          )}
          <div className="flex min-w-0 flex-col gap-2">
            <Link
              to={`/product/${offer.product.slug}`}
              className="text-[13px] font-semibold uppercase leading-snug underline-offset-4 hover:underline lg:text-[15px]"
            >
              {offer.product.name}
            </Link>
            {sizeText && <span className="text-[11px] text-dim">SIZE // {sizeText}</span>}
            <span className="text-[12px] text-dim line-through tabular-nums">
              {formatUAH(offer.list_price)}
            </span>
            <span className="text-[24px] font-bold tabular-nums lg:text-[28px]">
              {formatUAH(offer.amount)}
            </span>
          </div>
        </div>

        {status === "accepted" && (
          <>
            <p className="flex gap-2.5 text-[12px]">
              <span className="text-[#15803D]">✓</span>OFFER_ACCEPTED / HELD_FOR_YOU: {left}
            </p>
            <button
              type="button"
              onClick={() => setCheckoutOpen(true)}
              className="flex h-14 w-full items-center justify-center bg-ink text-[13px] font-bold tracking-[0.15em] text-paper transition-colors hover:bg-[#222] lg:h-[60px]"
            >
              CHECKOUT_AT_YOUR_PRICE →
            </button>
            <p className="text-[10px] leading-relaxed tracking-[0.12em] text-dim">
              DELIVERY IS ADDED AT CHECKOUT. PROMO CODES DON&apos;T APPLY TO OFFERS.
            </p>
          </>
        )}
        {status === "ordered" && (
          <div className="flex flex-col gap-2 border border-rule p-4">
            <span className="eyebrow text-[10px] text-[#15803D]">// ORDER_PLACED</span>
            <p className="text-[13px] leading-relaxed">
              This offer was checked out. Track the order with its number from your email.
            </p>
            <Link
              to="/orders"
              className="flex h-10 items-center text-[11px] tracking-[0.15em] underline underline-offset-[5px]"
            >
              TRACK_ORDER →
            </Link>
          </div>
        )}
        {status !== "accepted" && status !== "ordered" && (
          <div className="flex flex-col gap-2 border border-rule p-4">
            <span className="eyebrow text-[10px] text-status-error">// HOLD_ENDED</span>
            <p className="text-[13px] leading-relaxed">
              The 48 h hold on this offer has ended and the object went back to the archive.
            </p>
            <Link
              to={`/product/${offer.product.slug}`}
              className="flex h-10 items-center text-[11px] tracking-[0.15em] underline underline-offset-[5px]"
            >
              OPEN_OBJECT →
            </Link>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-screen w-full flex-col bg-paper font-mono text-ink">
      <Seo {...OFFER_META} path="/offer" />
      <Navbar variant="light" />

      <header className="flex flex-col gap-3 px-4 pb-5 pt-8 sm:px-8 md:px-12 lg:gap-4 lg:pb-8 lg:pt-12">
        <span className="eyebrow text-[10px] text-dim">// MAKE_OFFER</span>
        <h1 className="display text-[36px] sm:text-[48px] lg:text-[64px]">Your offer</h1>
        <div className="h-px bg-ink" />
      </header>

      <main className="flex-1 px-4 pb-16 sm:px-8 md:px-12 lg:pb-24">
        <div className="max-w-[640px]">{body}</div>
      </main>

      <Footer />

      {checkoutOpen && checkoutOffer && (
        <Suspense fallback={null}>
          <CheckoutModal
            isOpen={checkoutOpen}
            onClose={() => {
              setCheckoutOpen(false);
              fetchOffer();
            }}
            offer={checkoutOffer}
          />
        </Suspense>
      )}
    </div>
  );
}
