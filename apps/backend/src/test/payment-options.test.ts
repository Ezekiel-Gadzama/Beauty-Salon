import { describe, it, expect } from "vitest";
import { resolveDefaultPaymentMethod } from "../modules/payments/payment-options.service.js";

describe("resolveDefaultPaymentMethod", () => {
  const allowed = ["STRIPE", "YOOMONEY", "BANK_TRANSFER"] as const;

  it("prefers user preference when allowed", () => {
    expect(resolveDefaultPaymentMethod("US", "YOOMONEY", [...allowed])).toBe("YOOMONEY");
  });

  it("uses YooMoney for RU when available", () => {
    expect(resolveDefaultPaymentMethod("RU", undefined, [...allowed])).toBe("YOOMONEY");
  });

  it("falls back to Stripe outside RU", () => {
    expect(resolveDefaultPaymentMethod("DE", undefined, [...allowed])).toBe("STRIPE");
  });

  it("falls back to bank when Stripe missing", () => {
    expect(resolveDefaultPaymentMethod("DE", undefined, ["YOOMONEY", "BANK_TRANSFER"])).toBe("YOOMONEY");
  });
});
