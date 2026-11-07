import type { RequestHandler } from "express";
import type { ZodType } from "zod";
import fs from "fs";

export const validate = (
  schema: ZodType,
  type: "params" | "query" | "body" = "body",
): RequestHandler => {
  return async (req, res, next) => {
    let result;
    if (type === "query") {
      result = await schema.safeParseAsync(req.query);
    } else if (type === "params") {
      result = await schema.safeParseAsync(req.params);
    } else result = await schema.safeParseAsync(req.body);

    if (!result.success) {
      // Clean up any uploaded files from disk if validation fails
      if (req.file?.path && fs.existsSync(req.file.path)) {
        try {
          fs.unlinkSync(req.file.path);
        } catch {}
      }
      if (req.files) {
        const fileList = Array.isArray(req.files)
          ? req.files
          : Object.values(req.files).flat();
        for (const file of fileList) {
          if (file?.path && fs.existsSync(file.path)) {
            try {
              fs.unlinkSync(file.path);
            } catch {}
          }
        }
      }

      next(result.error);
      return;
    }

    req.body = result.data;

    next();
  };
};
