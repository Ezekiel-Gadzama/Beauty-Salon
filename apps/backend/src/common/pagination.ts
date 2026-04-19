import { z } from "zod";

const baseQuery = z.object({
  take: z.coerce.number().int().min(1).optional(),
  skip: z.coerce.number().int().min(0).optional(),
});

/**
 * Parses `take` / `skip` from query with per-route defaults and a hard cap.
 */
export function parseListQuery(
  query: unknown,
  opts: { defaultTake: number; maxTake: number }
): { take: number; skip: number } {
  const q = baseQuery.parse(query ?? {});
  const take = Math.min(q.take ?? opts.defaultTake, opts.maxTake);
  const skip = q.skip ?? 0;
  return { take, skip };
}
