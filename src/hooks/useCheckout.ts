import { syncCart } from "@/hooks/useCartSync";
import { useState, useMemo, useEffect } from "react";
import { rememberOrder } from "@/utils/trackUtils";
import { useCartStore } from "@/stores/useCartStore";
import { serializeCartItems } from "@/utils";
import { normalizeUaPhone } from "@/utils/phone";
import { computeTotal } from "@/utils/computeTotal";
import { CREATE_ORDER_URL } from "@/lib/constants/order";
import { fetchDeliveryCostPreview } from "@/api/novaPoshta";
import { checkPromo, PromoCheckError } from "@/api/promo";
import { computeDiscount, meetsMinOrder, type Promo } from "@/utils/promo";
import type { CartItem, NPCity, NPWarehouse, OrderStep, ShippingZone } from "@/interfaces";

/** Checkout of an accepted MAKE_OFFER: that one item at the offered price, no promo codes. */
export interface OfferCheckout {
  token: string;
  item: CartItem;
  name: string;
  email: string;
}

export interface ConfirmedOrder {
  order_number: string;
  created_at: string;
  customer_name: string;
  contact: string;
  shipping_zone: string;
  total_price: number;
  delivery_cost: number | null;
  promo_code?: string | null;
  discount?: number;
  items: Array<{
    name: string;
    selectedSize: string | number;
    price: number;
    cart_quantity: number;
  }>;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ERROR_MESSAGES: Record<string, string> = {
  RATE_LIMITED: "TOO_MANY_ATTEMPTS — please wait a few minutes and try again.",
  VALIDATION_ERROR: "Please check the form and try again.",
  OUT_OF_STOCK: "One of the items in your loadout just went out of stock. Please review your cart.",
  NOT_RELEASED:
    "One of the items in your loadout is still classified. It unlocks at its drop time.",
  INSUFFICIENT_STOCK: "Not enough stock left for one of your items. Please adjust the quantity.",
  NP_DELIVERY_COST_FAILED: "Couldn't calculate delivery cost right now. Please try again shortly.",
  PRODUCT_NOT_FOUND: "One of the items in your loadout is no longer available.",
  ORDER_CREATION_FAILED: "Something went wrong creating your order. Please try again.",
  PROMO_NOT_FOUND: "That promo code is no longer active. Remove it and try again.",
  PROMO_USED_UP: "That promo code has just been used up. Remove it and try again.",
  PROMO_MIN_ORDER: "Your order is below the promo code's minimum. Remove it and try again.",
  OFFER_NOT_ACTIVE: "This offer link has expired or was already used.",
  OFFER_NOT_FOUND: "This offer link has expired or was already used.",
  OFFER_EXPIRED: "The 48 h hold on this offer has ended.",
  OFFER_MISMATCH: "This offer doesn't match the item. Open the link from your email again.",
  OFFER_NO_PROMO: "Promo codes can't be used with an accepted offer.",
};

const PROMO_MESSAGES: Record<string, string> = {
  INVALID: "CODE_NOT_FOUND",
  NOT_FOUND: "CODE_NOT_FOUND",
  USED_UP: "CODE_USED_UP",
  RATE_LIMITED: "TOO_MANY_ATTEMPTS — try again in a few minutes",
  INTERNAL: "COULDN'T_CHECK_CODE — try again",
};

export function useCheckout(offer?: OfferCheckout) {
  const cartItems = useCartStore((state) => state.items);
  const clearCart = useCartStore((state) => state.clearCart);
  const offerItem = offer?.item;
  const items = useMemo(() => (offerItem ? [offerItem] : cartItems), [offerItem, cartItems]);

  // Recompute whenever the loadout changes (quantity edits in the cart while
  // this hook stays mounted). totalPrice() is a stable function reference, so
  // memoizing on it alone froze the total at its first value.
  const itemsTotal = useMemo(() => computeTotal(items), [items]);

  const [step, setStep] = useState<OrderStep>("form");
  const [orderNumber, setOrderNumber] = useState("");
  // The order exactly as create-order saved it (server prices, real delivery
  // cost) — the receipt is built from this, never from client-side numbers.
  const [confirmedOrder, setConfirmedOrder] = useState<ConfirmedOrder | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [name, setName] = useState(offer?.name ?? "");
  const [contact, setContact] = useState("");
  const [email, setEmail] = useState(offer?.email ?? "");
  // Recipient phone for the Nova Poshta waybill (Ukraine only).
  const [phone, setPhone] = useState("");
  const [zone, setZone] = useState<ShippingZone>("Ukraine");

  const [selectedCity, setSelectedCityState] = useState<NPCity | null>(null);
  const [selectedWarehouse, setSelectedWarehouse] = useState<NPWarehouse | null>(null);
  const [deliveryCost, setDeliveryCost] = useState<number | null>(null);
  const [isCalculatingDelivery, setIsCalculatingDelivery] = useState(false);

  const [country, setCountry] = useState("");
  const [intlCity, setIntlCity] = useState("");

  // Promo: checked by check-promo for the preview; create-order re-checks it
  // and computes the real discount inside the order transaction.
  const [promoInput, setPromoInput] = useState("");
  const [promo, setPromo] = useState<Promo | null>(null);
  const [isCheckingPromo, setIsCheckingPromo] = useState(false);
  const [promoError, setPromoError] = useState("");

  const isUkraine = zone === "Ukraine";
  // Only surface delivery-cost state while it's actually relevant — avoids
  // showing a stale value from a previous city/zone selection.
  const showDelivery = isUkraine && selectedCity !== null;
  const effectiveDeliveryCost = showDelivery ? deliveryCost : null;
  const effectiveIsCalculatingDelivery = showDelivery && isCalculatingDelivery;
  const promoBelowMin = promo !== null && !meetsMinOrder(itemsTotal, promo);
  const discount = promo && !promoBelowMin ? computeDiscount(itemsTotal, promo) : 0;
  const finalTotal = itemsTotal - discount + (isUkraine ? (effectiveDeliveryCost ?? 0) : 0);

  const applyPromo = async () => {
    const code = promoInput.trim().toUpperCase();
    if (!code || isCheckingPromo) return;
    setIsCheckingPromo(true);
    setPromoError("");
    try {
      setPromo(await checkPromo(code));
      setPromoInput("");
    } catch (err) {
      const key = err instanceof PromoCheckError ? err.code : "INTERNAL";
      setPromoError(PROMO_MESSAGES[key] ?? PROMO_MESSAGES.INTERNAL);
    } finally {
      setIsCheckingPromo(false);
    }
  };

  const removePromo = () => {
    setPromo(null);
    setPromoError("");
  };

  const normalizedPhone = normalizeUaPhone(phone);
  const isFormValid =
    name.trim().length > 0 &&
    contact.trim().length > 0 &&
    (email.trim().length === 0 || EMAIL_REGEX.test(email.trim())) &&
    (isUkraine
      ? selectedCity !== null && selectedWarehouse !== null && normalizedPhone !== null
      : country.trim().length > 0 && intlCity.trim().length > 0);

  const setSelectedCity = (city: NPCity | null) => {
    setSelectedCityState(city);
    setSelectedWarehouse(null);
    setDeliveryCost(null);
  };

  // Live delivery-cost preview once a city is chosen — display only, never
  // trusted at submit time (create-order recomputes it authoritatively).
  useEffect(() => {
    if (!isUkraine || !selectedCity || items.length === 0) {
      return;
    }
    let cancelled = false;
    const weightKg = items.reduce(
      (sum, item) => sum + (item.weight ?? 0.5) * item.cart_quantity,
      0
    );
    Promise.resolve()
      .then(() => {
        if (!cancelled) setIsCalculatingDelivery(true);
        return fetchDeliveryCostPreview(selectedCity.ref, weightKg, itemsTotal);
      })
      .then((cost) => {
        if (!cancelled) setDeliveryCost(cost);
      })
      .catch(() => {
        if (!cancelled) setDeliveryCost(null);
      })
      .finally(() => {
        if (!cancelled) setIsCalculatingDelivery(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCity, isUkraine, items, itemsTotal]);

  const reset = () => {
    setStep("form");
    setName(offer?.name ?? "");
    setContact("");
    setEmail(offer?.email ?? "");
    setPhone("");
    setZone("Ukraine");
    setSelectedCity(null);
    setCountry("");
    setIntlCity("");
    setErrorMsg("");
    setConfirmedOrder(null);
    setPromo(null);
    setPromoInput("");
    setPromoError("");
  };

  const handleClose = (onClose: () => void) => {
    // An offer checkout never touched the loadout.
    if (step === "success" && !offer) clearCart();
    reset();
    onClose();
  };

  const handleSubmit = async () => {
    if (!isFormValid || items.length === 0) return;
    setStep("submitting");

    const serializedItems = serializeCartItems(items);

    const payload = {
      customer_name: name.trim(),
      contact: contact.trim(),
      ...(email.trim() && { customer_email: email.trim() }),
      shipping_zone: zone,
      ...(isUkraine
        ? {
            city: selectedCity!.name,
            city_ref: selectedCity!.ref,
            np_branch: selectedWarehouse!.description,
            warehouse_ref: selectedWarehouse!.ref,
            recipient_phone: normalizedPhone,
          }
        : { country: country.trim(), city: intlCity.trim() }),
      items: serializedItems,
      // A code below its minimum is shown as not applied and not sent.
      ...(!offer && promo && !promoBelowMin && { promo_code: promo.code }),
      ...(offer && { offer_token: offer.token }),
    };

    try {
      const res = await fetch(CREATE_ORDER_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();

      if (!res.ok || json.error) {
        // The code changed since it was checked (paused, used up): drop it so
        // the next attempt goes through without it.
        if (typeof json.error === "string" && json.error.startsWith("PROMO_")) setPromo(null);
        // Something in the loadout changed: refresh it from the archive.
        if (
          ["OUT_OF_STOCK", "INSUFFICIENT_STOCK", "NOT_RELEASED", "PRODUCT_NOT_FOUND"].includes(
            json.error
          )
        )
          void syncCart(true);
        setErrorMsg(ERROR_MESSAGES[json.error] ?? "Something went wrong. Please try again.");
        setStep("error");
        return;
      }

      // The owner's Telegram alert is sent by create-order itself now.
      const createdOrderNumber: string = json.order.order_number;

      setOrderNumber(createdOrderNumber);
      rememberOrder(createdOrderNumber);
      setConfirmedOrder(json.order as ConfirmedOrder);
      setStep("success");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Unknown error occurred.";
      setErrorMsg(message);
      setStep("error");
    }
  };

  return {
    step,
    setStep,
    orderNumber,
    confirmedOrder,
    errorMsg,
    name,
    setName,
    contact,
    setContact,
    email,
    setEmail,
    phone,
    setPhone,
    phoneInvalid: phone.trim().length > 0 && normalizedPhone === null,
    zone,
    setZone,
    selectedCity,
    setSelectedCity,
    selectedWarehouse,
    setSelectedWarehouse,
    country,
    setCountry,
    intlCity,
    setIntlCity,
    deliveryCost: effectiveDeliveryCost,
    isCalculatingDelivery: effectiveIsCalculatingDelivery,
    isUkraine,
    isFormValid,
    items,
    total: finalTotal,
    itemsTotal,
    promoInput,
    setPromoInput: (v: string) => {
      setPromoInput(v);
      setPromoError("");
    },
    promo,
    promoBelowMin,
    discount,
    isCheckingPromo,
    promoError,
    applyPromo,
    removePromo,
    handleSubmit,
    handleClose,
  };
}
