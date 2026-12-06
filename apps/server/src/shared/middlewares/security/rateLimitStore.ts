import type { Store } from "express-rate-limit";
import { Redis } from "ioredis";
import { RedisStore, type RedisReply } from "rate-limit-redis";
import { env } from "../../../config/env";
import { logger } from "../../../config/logger";

let redis: Redis | undefined;

const getRedis = (url: string): Redis => {
  if (!redis) {
    redis = new Redis(url, {
      // Fail fast instead of queueing requests while Redis is down; the
      // limiters then let requests through (see `passOnStoreError`).
      maxRetriesPerRequest: 1,
    });
    redis.on("error", (error) => {
      logger.warn({ err: error }, "Rate-limit Redis error");
    });
  }
  return redis;
};

/**
 * Store for one limiter. With `REDIS_URL` set, counters live in Redis so all
 * server instances share them; otherwise `undefined` selects
 * express-rate-limit's per-process memory store.
 * `name` must be unique per limiter so routes never share a counter.
 */
export const createRateLimitStore = (name: string): Store | undefined => {
  if (!env.REDIS_URL) return undefined;
  const client = getRedis(env.REDIS_URL);
  return new RedisStore({
    prefix: `rl:${name}:`,
    sendCommand: (command: string, ...args: string[]) =>
      client.call(command, ...args) as Promise<RedisReply>,
  });
};

/** Whether limiters use a shared store (an outage then must not block traffic). */
export const usesSharedRateLimitStore = (): boolean => Boolean(env.REDIS_URL);

/** Closes the Redis connection, if one was opened. Call on shutdown. */
export const closeRateLimitStore = async (): Promise<void> => {
  if (!redis) return;
  const client = redis;
  redis = undefined;
  await client.quit().catch(() => client.disconnect());
};
