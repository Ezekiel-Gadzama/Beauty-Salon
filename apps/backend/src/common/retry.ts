import { Prisma } from "@prisma/client";

const RETRYABLE = new Set([
  "P2034",
  "P2028",
  "40001",
]);

export async function withTransactionRetry<T>(
  fn: () => Promise<T>,
  options: { maxAttempts?: number; label?: string } = {}
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 3;
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (e) {
      lastError = e;
      if (e instanceof Prisma.PrismaClientKnownRequestError && RETRYABLE.has(e.code)) {
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 20 * attempt));
          continue;
        }
      }
      throw e;
    }
  }
  throw lastError;
}
