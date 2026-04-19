# Pricing engine (checkout composition)

Order totals are built in one pipeline so fees stay predictable and auditable.

## Order of operations

1. **Product subtotal** — sum of line items (`OrderItem` × unit price).
2. **Tax** — from `TenantTaxSettings` (`NONE`, `FLAT`, or `PERCENT` on product subtotal). Stored as `Order.taxAmount`.
3. **Amount after tax** — subtotal + tax (see `computeTaxOnSubtotal` in `tenant-tax.ts`).
4. **Platform take** — percent of amount after tax by tenant `subscriptionPlan` (`platform-pricing.ts`). Stored as `Order.platformFeeAmount`.
5. **Payment-method surcharge** — `PaymentMethodConfig` percentage + fixed fee applied to *(after tax + platform fee)* via `applyTenantFees` / `fee-config.ts`.
6. **Total** — final customer charge; stored as `Order.totalAmount` and on the primary `Payment.amount`.

Referral codes and loyalty discounts are intentionally **not** mixed into payment-provider math; loyalty adjusts future orders via separate adjustment flows.

## Plan limits

Staff headcount and monthly appointment volume are enforced in `plan-limits.ts` (`assertCanAddStaff`, `assertMonthlyBookingBudget`).

## Environment

Platform operator APIs require `PLATFORM_ADMIN_ENABLED=true` and `PLATFORM_JWT_SECRET` (min 32 chars). Reminder worker respects `REMINDER_WORKER_ENABLED` (default on).
