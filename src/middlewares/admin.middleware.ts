import type { RequestHandler } from "express";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/api-error";

export const adminMiddleware: RequestHandler = async (req, res, next) => {
  if (req.user?.role === "ADMIN") {
    return next();
  }

  if (req.user?.id) {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { role: true },
    });

    if (user?.role === "ADMIN") {
      req.user.role = user.role;
      return next();
    }
  }

  return next(new ApiError(403, "Unauthorized"));
};
