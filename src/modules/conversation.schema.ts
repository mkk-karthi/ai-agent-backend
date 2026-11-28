import z from "zod";
import { prisma } from "../config/prisma";
import { ConversationShareType, FeedbackType } from "@prisma/client";

export const createConversationSchema = z.object({
  modelId: z.coerce.number().refine(async (val) => {
    try {
      const exists = await prisma.model.findFirst({ where: { id: val } });
      return !!exists;
    } catch {
      return false;
    }
  }, "The selected model is invalid"),
  prompt: z
    .string()
    .min(1, "prompt is required")
    .transform((v) => v.trim()),
  name: z.string().optional(),
  agentId: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .refine(async (val) => {
      if (!val) return true;
      try {
        const agent = await prisma.agent.findFirst({
          where: { id: val, status: "ACTIVE", deletedAt: null },
        });
        return !!agent;
      } catch {
        return false;
      }
    }, "The selected agent is invalid"),
  agentSubmittedDetails: z.record(z.string(), z.unknown()).optional(),
});

export const chatSchema = z
  .object({
    prompt: z
      .string()
      .min(1, "prompt is required")
      .transform((v) => v.trim()),
    modelId: z.coerce.number().refine(async (val) => {
      try {
        const exists = await prisma.model.findFirst({ where: { id: val } });
        return !!exists;
      } catch {
        return false;
      }
    }, "The selected model is invalid"),
    conversationId: z
      .string({ error: "Conversation id is required" })
      .min(1, "Conversation id is required")
      .refine(async (val) => {
        try {
          const exists = await prisma.conversation.findFirst({ where: { id: val } });
          return !!exists;
        } catch {
          return false;
        }
      }, "The selected conversation id is invalid"),
    id: z.string().optional(),
    timezone: z.string().optional(),
    locale: z.string().optional(),
    attachmentIds: z
      .union([z.string(), z.array(z.string())])
      .optional()
      .transform((val) => {
        if (!val) return [];
        return Array.isArray(val) ? val : [val];
      }),
  })
  .refine(
    async (data) => {
      if (data.id) {
        if (data.conversationId) {
          try {
            const exists = await prisma.conversationMessages.findFirst({
              where: { id: data.id, conversationId: data.conversationId },
            });
            return !!exists;
          } catch {
            return false;
          }
        } else return true;
      } else return true;
    },
    {
      message: "The selected id is invalid",
      path: ["id"],
    },
  );

export const retryChatSchema = z
  .object({
    conversationId: z.string().refine(async (val) => {
      if (val) {
        try {
          const exists = await prisma.conversation.findFirst({ where: { id: val } });
          return !!exists;
        } catch {
          return false;
        }
      } else return true;
    }, "The selected conversation id is invalid"),
    id: z.string(),
    timezone: z.string().optional(),
    locale: z.string().optional(),
  })
  .refine(
    async (data) => {
      if (data.id) {
        if (data.conversationId) return true;
        else return false;
      }
    },
    {
      message: "Conversation id is required",
      path: ["conversationId"],
    },
  )
  .refine(
    async (data) => {
      if (data.id) {
        if (data.conversationId) {
          try {
            const exists = await prisma.conversationMessages.findFirst({
              where: { id: data.id, conversationId: data.conversationId },
            });
            return !!exists;
          } catch {
            return false;
          }
        } else return true;
      } else return true;
    },
    {
      message: "The selected id is invalid",
      path: ["id"],
    },
  );

export const updateConversationSchema = z
  .object({
    name: z
      .string()
      .min(1, "Conversation name cannot be empty")
      .max(30, "Conversation name cannot exceed 30 characters")
      .transform((v) => v.trim())
      .optional(),
    isPinned: z.boolean().optional(),
  })
  .refine((data) => Object.values(data).some((val) => val !== undefined && val !== null), {
    message: "At least one field must be provided for update",
  });

export const conversationShareSchema = z
  .object({
    id: z.string().refine(async (val) => {
      if (val) {
        try {
          const exists = await prisma.conversation.findFirst({ where: { id: val } });
          return !!exists;
        } catch {
          return false;
        }
      } else return true;
    }, "The selected id is invalid"),
    type: z.enum(ConversationShareType),
    userMails: z
      .array(z.email("Invalid email").transform((v) => v.toLowerCase().trim()))
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === ConversationShareType.SPECIFIC_USER) {
      if (!data.userMails || data.userMails.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "At least one email is required for specific users",
          path: ["userMails"],
        });
      }
    }
  });

export const messageFeedbackSchema = z.object({
  feedback: z.enum(FeedbackType).nullable(),
});

export const stopStreamSchema = z.object({
  conversationId: z.string().min(1, "Conversation id is required"),
});

export type createConversationInput = z.infer<typeof createConversationSchema>;
export type chatInput = z.infer<typeof chatSchema>;
export type retryChatInput = z.infer<typeof retryChatSchema>;
export type updateConversationInput = z.infer<typeof updateConversationSchema>;
export type conversationShareInput = z.infer<typeof conversationShareSchema>;
export type messageFeedbackInput = z.infer<typeof messageFeedbackSchema>;
export type stopStreamInput = z.infer<typeof stopStreamSchema>;
