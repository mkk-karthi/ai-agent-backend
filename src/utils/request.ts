import type { Request } from "express";
import { ApiError } from "./api-error";

export function requireUser(req: Request) {
  if (!req.user) {
    throw new ApiError(401, "Please sign in to continue.");
  }
  return req.user;
}

export function parsePositiveIntParam(raw: unknown, label = "ID"): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new ApiError(400, `Valid ${label} is required.`);
  }
  return value;
}

export function isAbortLikeError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { name?: string; message?: string; code?: string };
  const msg = err.message?.toLowerCase() ?? "";
  return (
    err.name === "AbortError" ||
    err.name === "APIUserAbortError" ||
    err.code === "ABORT_ERR" ||
    msg.includes("aborted") ||
    msg.includes("abort")
  );
}
