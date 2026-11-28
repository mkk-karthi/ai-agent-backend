import { Status } from "@prisma/client";
import z from "zod";

export const createToolSchema = z.object({
  name: z
    .string()
    .min(1, "Tool name is required")
    .max(120, "Tool name cannot exceed 120 characters")
    .transform((v) => v.trim()),
  status: z.enum(Status).default(Status.ACTIVE),
});

export const updateToolSchema = z
  .object({
    name: z
      .string()
      .min(1, "Tool name cannot be empty")
      .max(120, "Tool name cannot exceed 120 characters")
      .transform((v) => v.trim())
      .optional(),
    status: z.enum(Status).optional(),
  })
  .refine((data) => Object.values(data).some((val) => val !== undefined && val !== null), {
    message: "At least one field must be provided for update",
  });

export const toggleToolStatusSchema = z.object({
  status: z.enum(Status),
});

export type CreateToolInput = z.infer<typeof createToolSchema>;
export type UpdateToolInput = z.infer<typeof updateToolSchema>;
export type ToggleToolStatusInput = z.infer<typeof toggleToolStatusSchema>;
