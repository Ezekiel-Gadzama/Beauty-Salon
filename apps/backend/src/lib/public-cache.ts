import type { Logger } from "pino";
import { getRedis } from "./redis.js";

const PREFIX = "public:salon:v1";

export async function cacheGetJson<T>(
  logger: Logger,
  key: string
): Promise<T | null> {
  const redis = await getRedis(logger);
  if (!redis) return null;
  const raw = await redis.get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function cacheSetJson(
  logger: Logger,
  key: string,
  value: unknown,
  ttlSec: number
): Promise<void> {
  const redis = await getRedis(logger);
  if (!redis) return;
  await redis.set(key, JSON.stringify(value), "EX", ttlSec);
}

export function publicCacheKey(slug: string, segment: string): string {
  return `${PREFIX}:${slug}:${segment}`;
}
