import z from "zod";
import { prisma } from "../config/prisma";
import { ConversationShareType } from "@prisma/client";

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

export type createConversationInput = z.infer<typeof createConversationSchema>;
export type chatInput = z.infer<typeof chatSchema>;
export type retryChatInput = z.infer<typeof retryChatSchema>;
export type conversationShareInput = z.infer<typeof conversationShareSchema>;
