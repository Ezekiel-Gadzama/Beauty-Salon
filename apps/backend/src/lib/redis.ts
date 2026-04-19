import { Redis } from "ioredis";
import type { Logger } from "pino";

let client: Redis | null = null;

export async function getRedis(logger: Logger): Promise<Redis | null> {
  const url = process.env.REDIS_URL;
  if (!url) return null;
  if (client) return client;
  client = new Redis(url, { maxRetriesPerRequest: 2 });
  client.on("error", (err: Error) => logger.error({ err }, "redis error"));
  return client;
}

export async function withBookingLock<T>(
  redis: Redis | null,
  staffId: string,
  startMs: number,
  fn: () => Promise<T>,
  ttlSec = 20
): Promise<T> {
  if (!redis) return fn();
  const key = `booking:${staffId}:${startMs}`;
  const ok = await redis.set(key, "1", "EX", ttlSec, "NX");
  if (!ok) {
    throw new Error("BOOKING_LOCK_BUSY");
  }
  return fn();
}
