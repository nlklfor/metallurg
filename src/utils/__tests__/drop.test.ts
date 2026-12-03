import { describe, expect, it } from "vitest";
import { formatCountdown, formatDropStamp, isClassified, notifyMeUrl, redact } from "../drop";

describe("drop helpers", () => {
  const now = Date.parse("2026-12-05T12:00:00Z");

  it("treats only future drop_at as classified", () => {
    expect(isClassified("2026-12-05T12:00:01Z", now)).toBe(true);
    expect(isClassified("2026-12-05T12:00:00Z", now)).toBe(false);
    expect(isClassified("2026-12-01T00:00:00Z", now)).toBe(false);
    expect(isClassified(null, now)).toBe(false);
    expect(isClassified("not a date", now)).toBe(false);
  });

  it("formats the countdown", () => {
    expect(formatCountdown(93_784_000)).toBe("01D 02:03:04");
    expect(formatCountdown(3_723_000)).toBe("01:02:03");
    expect(formatCountdown(-5)).toBe("00:00:00");
  });

  it("redacts letters but keeps spaces", () => {
    expect(redact("AJ 4")).toBe("██ █");
  });

  it("builds the bot deep link from the product id", () => {
    expect(notifyMeUrl("1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed")).toBe(
      "https://t.me/metallurgTm_bot?start=drop_1b9d6bcdbbfd4b2d9b5dab8dfbbd4bed"
    );
  });

  it("shows the drop time in Kyiv", () => {
    expect(formatDropStamp("2026-12-05T18:00:00Z")).toBe("05.12 / 20:00");
  });
});
