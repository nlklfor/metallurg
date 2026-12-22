import { describe, expect, it } from "vitest";
import {
  holdLeft,
  initialStepIndex,
  offerCartItem,
  offerReaction,
  offerSteps,
  type AcceptedOffer,
} from "@/utils/offer";

describe("offerSteps", () => {
  it("runs from price − max discount to price − 50 in 50 UAH steps", () => {
    const steps = offerSteps(9800, 500);
    expect(steps).toHaveLength(10);
    expect(steps[0]).toBe(9300);
    expect(steps[9]).toBe(9750);
    expect(steps.every((a, i) => i === 0 || a - steps[i - 1] === 50)).toBe(true);
  });
  it("keeps odd prices exact", () => {
    expect(offerSteps(4199, 150)).toEqual([4049, 4099, 4149]);
  });
  it("rounds a max discount down to the step and never goes below 50 UAH", () => {
    expect(offerSteps(1000, 120)).toEqual([900, 950]);
    expect(offerSteps(120, 500)).toEqual([70]);
    expect(offerSteps(60, 500)).toEqual([]);
  });
});

describe("initialStepIndex / offerReaction", () => {
  it("starts a third of the way down", () => {
    expect(initialStepIndex(10)).toBe(6);
    expect(initialStepIndex(1)).toBe(0);
  });
  it("labels by position in the range", () => {
    expect(offerReaction(9, 10)).toBe("STRONG_OFFER");
    expect(offerReaction(6, 10)).toBe("STRONG_OFFER");
    expect(offerReaction(4, 10)).toBe("FAIR_OFFER");
    expect(offerReaction(0, 10)).toBe("LOW_BALL");
    expect(offerReaction(0, 1)).toBe("STRONG_OFFER");
  });
});

const offer: AcceptedOffer = {
  status: "accepted",
  amount: 4000,
  list_price: 5000,
  size: "44",
  expires_at: "2026-12-22T12:00:00Z",
  customer_name: "N",
  email: "n@x.io",
  product: {
    id: "p1",
    name: "AJ1",
    slug: "aj1",
    image: "a.jpg",
    weight: 1.2,
    category: "footwear",
  },
};

describe("offerCartItem", () => {
  it("is one unit at the offered price and size", () => {
    const item = offerCartItem(offer);
    expect(item).toMatchObject({ id: "p1", price: 4000, selectedSize: "44", cart_quantity: 1 });
    expect(item.weight).toBe(1.2);
  });
  it("uses ONE_SIZE when the item has no sizes", () => {
    expect(offerCartItem({ ...offer, size: null }).selectedSize).toBe("ONE_SIZE");
  });
});

describe("holdLeft", () => {
  const end = Date.parse("2026-12-22T12:00:00Z");
  it("counts hours and minutes", () => {
    expect(holdLeft(offer.expires_at, end - (47 * 60 + 5) * 60000)).toBe("47H 05M");
  });
  it("is null once the hold ended", () => {
    expect(holdLeft(offer.expires_at, end)).toBeNull();
    expect(holdLeft(null, end)).toBeNull();
  });
});
