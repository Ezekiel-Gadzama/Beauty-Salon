import { randomBytes } from "node:crypto";

export function generateBankTransferReference(orderId: string): string {
  const short = orderId.replace(/[^a-zA-Z0-9]/g, "").slice(-10).toUpperCase() || orderId.slice(0, 10).toUpperCase();
  const rand = randomBytes(3).toString("hex").toUpperCase();
  return `ORDER-${short}-${rand}`;
}
