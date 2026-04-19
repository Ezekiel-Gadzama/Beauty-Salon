export type UserRole = "ADMIN" | "STAFF" | "CUSTOMER";

export type AppointmentStatus =
  | "PENDING"
  | "CONFIRMED"
  | "COMPLETED"
  | "CANCELLED";

export type OrderType = "POS" | "ONLINE";

export type OrderStatus =
  | "PENDING"
  | "AWAITING_PAYMENT"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export type PaymentMethod =
  | "CASH"
  | "CARD"
  | "ONLINE"
  | "STRIPE"
  | "YOOMONEY"
  | "BANK_TRANSFER";

export type PaymentStatus =
  | "PENDING"
  | "PARTIALLY_PAID"
  | "COMPLETED"
  | "FAILED"
  | "REFUNDED"
  | "REVERSED";

export type SubscriptionPlan = "BASIC" | "PRO" | "ENTERPRISE";

export type SubscriptionBillingStatus =
  | "ACTIVE"
  | "PAST_DUE"
  | "CANCELED"
  | "TRIALING";

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  tenantId: string;
  tokenVersion: number;
}

export interface ApiErrorBody {
  message: string;
  code?: string;
  details?: unknown;
}
