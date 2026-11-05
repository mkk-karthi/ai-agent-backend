import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { ApiError } from "../utils/api-error";
import logger from "../utils/logger";

import fs from "fs";

export const errorMiddleware: ErrorRequestHandler = (err, req, res, next) => {
  logger.error(err);

  // Clean up any uploaded multer files if error occurred before/during request handling
  const uploadedFiles = req.files
    ? Array.isArray(req.files)
      ? req.files
      : Object.values(req.files).flat()
    : req.file
      ? [req.file]
      : [];

  for (const f of uploadedFiles as Express.Multer.File[]) {
    if (f?.path && fs.existsSync(f.path)) {
      try {
        fs.unlinkSync(f.path);
      } catch {}
    }
  }

  if (err instanceof ZodError) {
    let errors: { [index: string]: string } = {};
    err.issues.forEach((v) => {
      const fieldName = v.path.join(".");
      const errorMessage = v.message;

      errors[fieldName] = errorMessage;
    });

    res.status(400).json({
      success: false,
      code: 400,
      message: "Validation failed",
      errors: errors,
    });
    return;
  }

  if (err instanceof ApiError) {
    res.status(err.status || 400).json({
      success: false,
      code: err.status || 400,
      message: err.message,
      errors: err.details,
    });
    return;
  }

  res.status(500).json({ success: false, code: 500, message: "Internal server error" });
};
