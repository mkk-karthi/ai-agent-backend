import type { Request, RequestHandler } from "express";
import { ApiError } from "../utils/api-error";
import { verifyAccessToken } from "../utils/jwt";
import logger from "../utils/logger";
import { prisma } from "../config/prisma";
import { appConfig } from "../config/app.config";
import { redisStore } from "../utils/redis-store";

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        role?: string;
      };
    }
  }
}

export const whitelistPaths: (string | RegExp)[] = appConfig.security.whitelistPaths;

export const isWhitelisted = (req: Request): boolean => {
  const currentPath = req.path;
  const originalUrl = req.originalUrl?.split("?")[0] || "";
  const baseUrl = req.baseUrl || "";

  const candidates = [
    currentPath,
    originalUrl,
    originalUrl.replace(/^\/api/, ""),
    `${baseUrl}${currentPath}`.replace(/^\/api/, ""),
  ].filter(Boolean);

  return whitelistPaths.some((rule) => {
    if (typeof rule === "string") {
      return candidates.some(
        (candidate) =>
          candidate === rule || candidate.startsWith(`${rule}/`) || candidate.startsWith(rule),
      );
    }
    return candidates.some((candidate) => rule.test(candidate));
  });
};

export const authenticate: RequestHandler = async (req, res, next) => {
  const whitelisted = isWhitelisted(req);
  const authorization =
    req.headers.authorization ||
    (typeof req.query.token === "string" ? `Bearer ${req.query.token}` : undefined);

  if (!authorization) {
    if (whitelisted) {
      return next();
    }
    logger.warn("Authorization is required");
    return next(new ApiError(401, "Unauthorized"));
  }

  const [scheme, token] = authorization.split(" ");
  if (scheme !== "Bearer" || !token) {
    if (whitelisted) {
      return next();
    }
    logger.warn("Invalid Token format");
    return next(new ApiError(401, "Unauthorized"));
  }

  try {
    const payload = verifyAccessToken(token);

    let user = await redisStore.get<{ id: string; role: string; status: string }>(
      appConfig.redis.keys.userAuth(payload.userId),
      { optional: true },
    );
    if (!user) {
      user = await prisma.user.findFirst({
        where: { id: payload.userId },
        select: { id: true, role: true, status: true },
      });
      if (user) {
        await redisStore.set(
          appConfig.redis.keys.userAuth(user.id),
          user,
          appConfig.redis.cacheTtlSeconds.userAuth,
          { optional: true },
        );
      }
    }

    if (!user) {
      if (whitelisted) return next();
      return next(new ApiError(400, "Invalid Token"));
    } else if (user.status !== "ACTIVE") {
      if (whitelisted) return next();
      return next(new ApiError(401, "Unauthorized"));
    }

    req.user = { id: user.id, role: user.role };
    return next();
  } catch {
    if (whitelisted) {
      return next();
    }
    logger.warn("Invalid Token");
    return next(new ApiError(401, "Unauthorized"));
  }
};
