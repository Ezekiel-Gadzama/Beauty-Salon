import { describe, it, expect, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { withTransactionRetry } from "../common/retry.js";

describe("withTransactionRetry", () => {
  it("retries on P2034 then succeeds", async () => {
    let n = 0;
    const fn = vi.fn().mockImplementation(async () => {
      n += 1;
      if (n < 2) {
        const e = new Prisma.PrismaClientKnownRequestError("serialization conflict", {
          code: "P2034",
          clientVersion: "0.0.0",
        });
        throw e;
      }
      return "ok";
    });

    const out = await withTransactionRetry(fn, { maxAttempts: 3 });
    expect(out).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
