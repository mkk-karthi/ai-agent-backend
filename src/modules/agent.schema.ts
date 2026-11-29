import { AgentFieldType, Status } from "@prisma/client";
import { appConfig } from "../config/app.config";
import z from "zod";

export const agentFieldSchema = z
  .object({
    id: z.coerce.number().optional(),
    key: z
      .string()
      .min(1, "Field key is required")
      .max(150)
      .regex(/^[a-zA-Z0-9_]+$/, "Field key must contain only letters, numbers, and underscores")
      .transform((v) => v.trim()),
    label: z
      .string()
      .min(1, "Field label is required")
      .max(150)
      .transform((v) => v.trim()),
    type: z.enum(AgentFieldType),
    isRequired: z.coerce.boolean().default(false),
    maxFile: z.coerce.number().int().min(1).default(1),
    selectOptions: z
      .union([
        z
          .array(z.string())
          .transform((arr) => arr.map((s) => s.trim()).filter((s) => s.length > 0)),
        z.string().transform((str) => {
          try {
            const parsed = JSON.parse(str);
            return Array.isArray(parsed)
              ? parsed.map((s: unknown) => String(s).trim()).filter((s: string) => s.length > 0)
              : [];
          } catch {
            return str
              .split("\n")
              .flatMap((line) => line.split(","))
              .map((s) => s.trim())
              .filter((s) => s.length > 0);
          }
        }),
      ])
      .nullish(),
    sortOrder: z.coerce.number().int().default(0),
  })
  .superRefine((data, ctx) => {
    if (data.type === AgentFieldType.SELECT) {
      const validOptions = (data.selectOptions || []).map((s) => s.trim()).filter(Boolean);
      if (validOptions.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Select options are required for SELECT fields",
          path: ["selectOptions"],
        });
      } else {
        const seen = new Set<string>();
        const duplicates = new Set<string>();
        for (const opt of validOptions) {
          if (seen.has(opt)) {
            duplicates.add(opt);
          } else {
            seen.add(opt);
          }
        }
        if (duplicates.size > 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Duplicate select options are not allowed: ${Array.from(duplicates)
              .map((d) => `"${d}"`)
              .join(", ")}`,
            path: ["selectOptions"],
          });
        }
      }
    }
  });

export const inputFieldsParser = z
  .union([
    z.array(agentFieldSchema),
    z.string().transform((val) => {
      try {
        return JSON.parse(val);
      } catch {
        return [];
      }
    }),
  ])
  .pipe(
    z
      .array(agentFieldSchema)
      .min(1, "At least one input field is required")
      .max(
        appConfig.agent.maxDynamicFields,
        `A maximum of ${appConfig.agent.maxDynamicFields} dynamic fields is allowed`,
      )
      .refine(
        (fields) => {
          const keys = fields.map((f) => f.key.trim().toLowerCase());
          return new Set(keys).size === keys.length;
        },
        {
          message: "Duplicate field keys are not allowed. Each field must have a unique key.",
        },
      ),
  );

export const createAgentSchema = z.object({
  name: z
    .string()
    .min(1, "Agent name is required")
    .max(120, "Agent name cannot exceed 120 characters")
    .transform((v) => v.trim()),
  thumbnailImage: z.string().nullish(),
  description: z.string().max(2000).nullish(),
  systemPrompt: z
    .string()
    .min(1, "System prompt is required")
    .transform((v) => v.trim()),
  toolId: z.coerce.number().int().positive("A valid Tool ID is required"),
  status: z.enum(Status).default(Status.ACTIVE),
  temperature: z.coerce
    .number()
    .min(0.1, "Temperature must be between 0.1 and 1.0")
    .max(1.0, "Temperature must be between 0.1 and 1.0")
    .default(0.7)
    .optional(),
  maxTokens: z.coerce
    .number()
    .int()
    .min(appConfig.ai.defaultMaxTokens, "Max tokens must be at least 1")
    .max(32768)
    .default(appConfig.ai.defaultMaxTokens)
    .optional(),
  inputFields: inputFieldsParser,
});

export const updateAgentSchema = z.object({
  name: z
    .string()
    .min(1, "Agent name cannot be empty")
    .max(120)
    .transform((v) => v.trim())
    .optional(),
  thumbnailImage: z.string().nullish(),
  removeThumbnail: z.union([z.boolean(), z.string()]).optional(),
  description: z.string().max(2000).nullish(),
  systemPrompt: z
    .string()
    .min(1, "System prompt cannot be empty")
    .transform((v) => v.trim())
    .optional(),
  temperature: z.coerce
    .number()
    .min(0.1, "Temperature must be between 0.1 and 1.0")
    .max(1.0, "Temperature must be between 0.1 and 1.0")
    .optional(),
  maxTokens: z.coerce.number().int().min(1, "Max tokens must be at least 1").max(32768).optional(),
  toolId: z.coerce.number().int().positive().optional(),
  status: z.enum(Status).optional(),
  inputFields: inputFieldsParser.optional(),
});

export const toggleAgentStatusSchema = z.object({
  status: z.enum(Status),
});

export type AgentFieldInput = z.infer<typeof agentFieldSchema>;
export type CreateAgentInput = z.infer<typeof createAgentSchema>;
export type UpdateAgentInput = z.infer<typeof updateAgentSchema>;
export type ToggleAgentStatusInput = z.infer<typeof toggleAgentStatusSchema>;
