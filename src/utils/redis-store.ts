import { redisClient } from "../config/redis";
import logger from "./logger";

interface RedisStoreOptions {
  optional?: boolean;
}

function isRedisReady(): boolean {
  return redisClient.status === "ready";
}

export const redisStore = {
  async get<T = string>(key: string, options?: RedisStoreOptions): Promise<T | null> {
    if (options?.optional && !isRedisReady()) return null;
    try {
      const raw = await redisClient.get(key);
      return raw !== null ? (JSON.parse(raw) as T) : null;
    } catch (err) {
      if (options?.optional) {
        logger.warn("Redis get warning:", err);
        return null;
      }
      throw err;
    }
  },

  async set(
    key: string,
    value: unknown,
    ttlSeconds: number,
    options?: RedisStoreOptions,
  ): Promise<void> {
    if (options?.optional && !isRedisReady()) return;
    try {
      await redisClient.set(key, JSON.stringify(value), "EX", ttlSeconds);
    } catch (err) {
      if (options?.optional) {
        logger.warn("Redis set warning:", err);
        return;
      }
      throw err;
    }
  },

  async del(keys: string | string[], options?: RedisStoreOptions): Promise<void> {
    const keyList = Array.isArray(keys) ? keys : [keys];
    if (keyList.length === 0) return;
    if (options?.optional && !isRedisReady()) return;
    try {
      await redisClient.del(...keyList);
    } catch (err) {
      if (options?.optional) {
        logger.warn("Redis del warning:", err);
        return;
      }
      throw err;
    }
  },
};
