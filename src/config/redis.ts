import Redis from "ioredis";
import logger from "../utils/logger";
import { env } from "./env";

export const redisClient = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: 1,
  retryStrategy(times) {
    if (times > 3) return null; // stop reconnecting if unreachable
    return Math.min(times * 200, 1000);
  },
  lazyConnect: true,
});

redisClient.on("error", (err) => {
  logger.warn("Redis client warning/error:", err.message || err);
});

// Attempt lazy connection
(async () => {
  try {
    await redisClient.connect();
    logger.info("Connected to Redis successfully");
  } catch (err: any) {
    logger.warn("Redis initial connection warning:", err.message || err);
  }
})();
