import { describe, it, expect } from "vitest";
import { Decimal } from "@prisma/client/runtime/library";
import { computeTotalWithFees } from "../modules/payments/fees.js";

describe("computeTotalWithFees", () => {
  it("adds percentage and fixed fee", () => {
    const subtotal = new Decimal("100.00");
    const { feeAmount, totalAmount } = computeTotalWithFees(subtotal, new Decimal("2.5"), new Decimal("1"));
    expect(feeAmount.toFixed(2)).toBe("3.50");
    expect(totalAmount.toFixed(2)).toBe("103.50");
  });

  it("handles zero fees", () => {
    const subtotal = new Decimal("50");
    const { feeAmount, totalAmount } = computeTotalWithFees(subtotal, new Decimal("0"), new Decimal("0"));
    expect(feeAmount.toFixed(2)).toBe("0.00");
    expect(totalAmount.toFixed(2)).toBe("50.00");
  });
});
