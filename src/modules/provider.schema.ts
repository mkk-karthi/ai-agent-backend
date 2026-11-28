import z from "zod";
import { Status } from "@prisma/client";
import { appConfig } from "../config/app.config";

export const tokenUsageSchema = z.object({
  type: z.enum(["day", "week"], "Type is invalid"),
  limit: z.coerce.number().int().positive().max(10, "Type is not be greater than 10").default(4),
  userId: z.string().optional(),
});

export const updateProviderSchema = z
  .object({
    token: z.string().transform((v) => v.trim()),
    status: z.enum(Status),
    maxHourlyTokens: z.number().int().nonnegative().min(appConfig.ai.defaultMaxTokens).nullable(),
    maxDailyTokens: z.number().int().nonnegative().min(appConfig.ai.defaultMaxTokens).nullable(),
    maxMonthlyTokens: z.number().int().nonnegative().min(appConfig.ai.defaultMaxTokens).nullable(),
  })
  .partial()
  .refine((data) => Object.values(data).some((val) => val !== undefined && val !== null), {
    message: "At least one provider field must be provided",
    path: ["maxHourlyTokens"],
  })
  .superRefine((data, ctx) => {
    const hasLimitField =
      data.maxHourlyTokens !== undefined ||
      data.maxDailyTokens !== undefined ||
      data.maxMonthlyTokens !== undefined;

    if (!hasLimitField) return;

    const hourly = data.maxHourlyTokens;
    const daily = data.maxDailyTokens;
    const monthly = data.maxMonthlyTokens;

    const hasHourly = typeof hourly === "number" && hourly > 0;
    const hasDaily = typeof daily === "number" && daily > 0;
    const hasMonthly = typeof monthly === "number" && monthly > 0;

    // At least one limit field required when updating limits
    if (
      data.token === undefined &&
      data.status === undefined &&
      !hasHourly &&
      !hasDaily &&
      !hasMonthly
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "At least one token limit (hourly, daily, or monthly) is required",
        path: ["maxHourlyTokens"],
      });
      return;
    }

    // Hourly <= Daily and Daily <= Hourly * 24
    if (hasHourly && hasDaily) {
      if (daily < hourly) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Daily limit must be greater than or equal to hourly limit",
          path: ["maxDailyTokens"],
        });
      } else if (daily > hourly * 24) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Daily limit cannot exceed ${(hourly * 24).toLocaleString()}`,
          path: ["maxDailyTokens"],
        });
      }
    }

    // Daily <= Monthly and Monthly <= Daily * 30
    if (hasDaily && hasMonthly) {
      if (monthly < daily) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Monthly limit must be greater than or equal to daily limit",
          path: ["maxMonthlyTokens"],
        });
      } else if (monthly > daily * 30) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Monthly limit cannot exceed ${(daily * 30).toLocaleString()}`,
          path: ["maxMonthlyTokens"],
        });
      }
    }

    // Hourly <= Monthly and Monthly <= Hourly * 24 * 30 (when Daily is NOT set)
    if (hasHourly && hasMonthly && !hasDaily) {
      if (monthly < hourly) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Monthly limit must be greater than or equal to hourly limit",
          path: ["maxMonthlyTokens"],
        });
      } else if (monthly > hourly * 24 * 30) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Monthly limit cannot exceed ${(hourly * 24 * 30).toLocaleString()}`,
          path: ["maxMonthlyTokens"],
        });
      }
    }
  });

export const updateModelSchema = z.object({
  status: z.enum(Status),
});

export type tokenUsageInput = z.infer<typeof tokenUsageSchema>;
export type updateProviderInput = z.infer<typeof updateProviderSchema>;
export type updateModelInput = z.infer<typeof updateModelSchema>;
