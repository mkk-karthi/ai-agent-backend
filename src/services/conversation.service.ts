import fs from "fs";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/api-error";
import type { PaginationType } from "../modules/common.schema";
import { ConversationShareType, Status, Prisma, FeedbackType } from "@prisma/client";
import type {
  conversationShareInput,
  createConversationInput,
} from "../modules/conversation.schema";
import { appConfig } from "../config/app.config";
import { AiService } from "./ai.service";
import logger from "../utils/logger";
import { validateAgentSubmission } from "../utils/agent-validator";
import type { SaveMessageInput, SaveToolExecutionsParams } from "../types/conversation.types";

async function verifySpecificUserAccess(userId: string | undefined, allowedEmails?: string[] | null) {
  if (!userId) {
    throw new ApiError(401, "Please sign in to access this conversation.");
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  if (!user) {
    throw new ApiError(403, "Permission denied.");
  }
  const userEmail = user.email.toLowerCase().trim();
  const hasAccess = allowedEmails?.some((mail) => mail.toLowerCase().trim() === userEmail);
  if (!hasAccess) {
    throw new ApiError(403, "Permission denied.");
  }
}

export const conversationService = {
  async conversationList({ nextToken, pageSize, search }: PaginationType, userId: string) {
    let cursorTime: Date | null = null;
    if (nextToken) {
      try {
        const cursorRows = await prisma.$queryRaw<Array<{ lastMessageAt: Date }>>`
          SELECT COALESCE(MAX(m."createdAt"), c."createdAt") AS "lastMessageAt"
          FROM conversations c
          LEFT JOIN conversation_messages m 
            ON m."conversationId" = c.id 
            AND m.status = 'ACTIVE' 
            AND m."deletedAt" IS NULL
          WHERE c.id = ${nextToken}::uuid
            AND c."userId" = ${userId}::uuid
            AND c.status = 'ACTIVE'
            AND c."deletedAt" IS NULL
          GROUP BY c.id, c."createdAt"
        `;

        const cursor = cursorRows[0];
        if (!cursor) {
          throw new ApiError(400, "Invalid nextToken");
        }
        cursorTime = cursor.lastMessageAt;
      } catch (err) {
        if (err instanceof ApiError) throw err;
        throw new ApiError(400, "Invalid nextToken");
      }
    }

    const searchCondition = search?.trim()
      ? Prisma.sql`AND c.name ILIKE ${`%${search.trim()}%`}`
      : Prisma.empty;

    const cursorCondition =
      cursorTime && nextToken
        ? Prisma.sql`HAVING (
            COALESCE(MAX(m."createdAt"), c."createdAt") < ${cursorTime}
            OR (
              COALESCE(MAX(m."createdAt"), c."createdAt") = ${cursorTime}
              AND c.id < ${nextToken}::uuid
            )
          )`
        : Prisma.empty;

    const data = await prisma.$queryRaw<Array<{ id: string; name: string; isPinned: boolean }>>`
      SELECT 
        c.id, 
        c.name, 
        c."isPinned"
      FROM conversations c
      LEFT JOIN conversation_messages m 
        ON m."conversationId" = c.id 
        AND m.status = 'ACTIVE' 
        AND m."deletedAt" IS NULL
      WHERE c."userId" = ${userId}::uuid
        AND c."isPinned" = false
        AND c.status = 'ACTIVE'
        AND c."deletedAt" IS NULL
        ${searchCondition}
      GROUP BY c.id, c.name, c."isPinned", c."createdAt"
      ${cursorCondition}
      ORDER BY COALESCE(MAX(m."createdAt"), c."createdAt") DESC, c.id DESC
      LIMIT ${pageSize + 1}
    `;

    let nextId: string | undefined;
    if (data.length > pageSize) {
      nextId = data.at(-1)?.id;
      data.pop();
    }

    return { data, pageSize, nextToken: nextId };
  },

  async pinnedConversationList(userId: string) {
    const data = await prisma.$queryRaw<Array<{ id: string; name: string; isPinned: boolean }>>`
      SELECT 
        c.id, 
        c.name, 
        c."isPinned"
      FROM conversations c
      LEFT JOIN conversation_messages m 
        ON m."conversationId" = c.id 
        AND m.status = 'ACTIVE' 
        AND m."deletedAt" IS NULL
      WHERE c."userId" = ${userId}::uuid
        AND c."isPinned" = true
        AND c.status = 'ACTIVE'
        AND c."deletedAt" IS NULL
      GROUP BY c.id, c.name, c."isPinned", c."createdAt"
      ORDER BY COALESCE(MAX(m."createdAt"), c."createdAt") DESC, c.id DESC
    `;

    return data;
  },

  async getConversation(conversationId: string, userId: string) {
    try {
      const data = await prisma.conversation.findFirst({
        where: {
          id: conversationId,
          userId,
          // OR: [{ conversationShare: { conversationId } }, { userId }],
          status: "ACTIVE",
          deletedAt: null,
        },
        select: {
          id: true,
          name: true,
          agentId: true,
          agentSubmittedDetails: true,
          agent: {
            select: {
              id: true,
              name: true,
              thumbnailImage: true,
              description: true,
            },
          },
          conversationShare: {
            select: { id: true, type: true, userMails: true },
          },
        },
      });

      if (!data) {
        throw new ApiError(404, "Conversation not found");
      }
      return data;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(400, "Invalid Id");
    }
  },

  async createConversation(data: createConversationInput, userId: string, signal: AbortSignal) {
    if (signal.aborted) {
      throw new ApiError(499, "Conversation creation aborted by client");
    }

    let agentDetails: any = null;
    if (data.agentId) {
      agentDetails = await validateAgentSubmission(
        data.agentId,
        data.agentSubmittedDetails as Record<string, unknown> | undefined,
      );
    }

    if (signal.aborted) {
      throw new ApiError(499, "Conversation creation aborted by client");
    }

    const aiProvider = new AiService(data.modelId, userId);
    const { providerId } = await aiProvider.init();

    if (signal.aborted) {
      throw new ApiError(499, "Conversation creation aborted by client");
    }

    let titleContent = data.name?.trim();
    let convertationTitle: any = null;

    if (!titleContent && data.agentId && agentDetails) {
      let firstVal = "";
      if (data.agentSubmittedDetails && typeof data.agentSubmittedDetails === "object") {
        const rawFirst = Object.values(data.agentSubmittedDetails).find(
          (v) => v !== null && v !== undefined && String(v).trim().length > 0,
        );
        firstVal = rawFirst !== undefined ? String(rawFirst).trim() : "";
      }
      titleContent = firstVal ? `${agentDetails.name} — ${firstVal}` : agentDetails.name;
    }

    if (!titleContent) {
      // Skip AI for very short prompts — use them directly as title
      const trimmedPrompt = data.prompt.trim();
      const wordCount = trimmedPrompt.split(/\s+/).length;

      if (wordCount <= 5 && trimmedPrompt.length <= 40) {
        titleContent = trimmedPrompt;
      } else {
        try {
          // Truncate prompt to avoid wasting tokens; first 400 chars is enough context
          const promptSnippet = trimmedPrompt.slice(0, 400);

          convertationTitle = await aiProvider.generate({
            messages: [
              {
                role: "system",
                content:
                  "You are a conversation title generator. Your only job is to output a short, plain-text title of 3 to 6 words that captures the main topic of the user message. Output the title and nothing else — no punctuation at the end, no quotes, no labels, no explanation, no markdown.",
              },
              {
                role: "user",
                content: promptSnippet,
              },
            ],
            temperature: 0.2,
            maxTokens: 200,
            signal,
          });

          titleContent = (convertationTitle?.content || "")
            .trim()
            // Remove surrounding quotes (single, double, smart)
            .replace(/^[\u201C\u2018"'`]+|[\u201D\u2019"'`]+$/g, "")
            // Remove common label prefixes any provider might emit
            .replace(/^(title|topic|subject|heading|conversation|chat)\s*[:–—-]\s*/i, "")
            // Remove markdown symbols
            .replace(/[#*_~]/g, "")
            // Collapse whitespace and strip trailing punctuation
            .replace(/\s+/g, " ")
            .replace(/[.!?,;:]+$/g, "")
            .trim();
        } catch (err: any) {
          if (signal.aborted || err?.name === "AbortError" || err?.name === "APIUserAbortError") {
            throw new ApiError(499, "Conversation creation aborted by client");
          }
          logger.warn("Failed to generate title via AI, using fallback", err);
        }
      }

      if (!titleContent) {
        titleContent = data.prompt.trim().slice(0, 50);
      }
    }

    if (signal.aborted) {
      throw new ApiError(499, "Conversation creation aborted by client");
    }

    // Enforce max length: 60 chars, break at word boundary to avoid truncating mid-word
    if (titleContent && titleContent.length > 60) {
      const cut = titleContent.slice(0, 60);
      const lastSpace = cut.lastIndexOf(" ");
      titleContent = lastSpace > 30 ? cut.slice(0, lastSpace) : cut;
    }

    const conversation = await prisma.$transaction(async (tx) => {
      const conv = await tx.conversation.create({
        data: {
          name: titleContent,
          userId,
          agentId: data.agentId || null,
          agentSubmittedDetails: data.agentSubmittedDetails
            ? (data.agentSubmittedDetails as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        },
        select: { id: true, name: true, createdAt: true },
      });

      if (convertationTitle) {
        await this.saveToolExecutions(
          {
            conversationId: conv.id,
            userId,
            providerId,
            modelId: data.modelId,
            triggerRole: "SYSTEM",
            triggerContent: data.prompt,
            lastMessageId: null,
            status: "DRAFT",
            tools: [
              {
                name: "conversation_title_generator",
                args: JSON.stringify({ prompt: data.prompt }),
                response: titleContent,
                isError: false,
                tokenUsage: convertationTitle?.usage,
              },
            ],
          },
          tx,
        );
      }

      return conv;
    });

    if (signal.aborted) {
      logger.warn(`createConversation: Stream aborted`);
      // If the client aborted while or immediately after conversation was saved in DB, clean it up
      try {
        await this.deleteConversation(conversation.id, userId);
      } catch (delErr) {
        logger.warn(`Failed to clean up aborted conversation ${conversation.id}:`, delErr);
      }
      throw new ApiError(499, "Conversation creation aborted by client");
    }

    return conversation;
  },

  async updateConversation(conversationId: string, name: string, userId: string) {
    try {
      const data = await prisma.conversation.update({
        where: { id: conversationId, userId, status: "ACTIVE" },
        data: { name },
        select: {
          id: true,
          name: true,
        },
      });
      return data;
    } catch {
      throw new ApiError(400, "Invalid Id");
    }
  },

  async deleteConversation(conversationId: string, userId: string) {
    try {
      const messages = await prisma.conversationMessages.findMany({
        where: { conversationId, userId, deletedAt: null },
        select: { id: true },
      });

      if (messages.length > 0) {
        await this.inactivateMessagesAndRemoveFiles(messages.map((m) => m.id));
      }

      const data = await prisma.conversation.update({
        where: { id: conversationId, userId },
        data: { status: "INACTIVE", deletedAt: new Date() },
        select: {
          id: true,
          name: true,
        },
      });

      return data;
    } catch {
      throw new ApiError(400, "Invalid Id");
    }
  },

  async conversationMessages(
    conversationId: string,
    { pageSize, nextToken }: PaginationType,
    userId?: string,
  ) {
    const conversation = await prisma.conversation.findFirst({
      where: {
        id: conversationId,
        OR: [{ conversationShare: { conversationId } }, { userId }],
        status: "ACTIVE",
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
      },
    });

    if (!conversation) throw new ApiError(404, "Invalid Conversation id");

    const args: Prisma.ConversationMessagesFindManyArgs = {
      where: {
        conversationId,
        status: "ACTIVE",
        deletedAt: null,
      },
      select: {
        id: true,
        message: true,
        role: true,
        modelId: true,
        isError: true,
        feedback: true,
        attachments: {
          select: {
            id: true,
            originalName: true,
            storedName: true,
            mimeType: true,
            size: true,
          },
        },
      },
      skip: 0,
      take: pageSize + 1,
      orderBy: {
        createdAt: "desc",
      },
    };

    if (nextToken) {
      try {
        const exist = await prisma.conversationMessages.findFirst({
          where: { id: nextToken },
        });
        if (!exist) throw new ApiError(400, "Invalid nextToken");
      } catch {
        throw new ApiError(400, "Invalid nextToken");
      }

      args.cursor = {
        id: nextToken,
      };
    }
    const data = await prisma.conversationMessages.findMany(args);

    let nextId: string | undefined;
    if (data.length > pageSize) {
      nextId = data.at(-1)?.id;
      data.pop();
    }
    // data?.reverse();

    return { data, pageSize, nextToken: nextId };
  },

  async updateMessageFeedback(id: string, userId: string, feedback: FeedbackType | null) {
    const message = await prisma.conversationMessages.findFirst({
      where: {
        id,
        role: "ASSISTANT",
        status: "ACTIVE",
        deletedAt: null,
        conversation: {
          userId,
        },
      },
      select: {
        id: true,
      },
    });

    if (!message) {
      throw new ApiError(404, "Assistant message not found or unauthorized");
    }

    const updated = await prisma.conversationMessages.update({
      where: { id },
      data: { feedback },
      select: {
        id: true,
        feedback: true,
      },
    });

    return updated;
  },

  async deleteConversationMessage(id: string, userId: string) {
    const message = await prisma.conversationMessages.findFirst({
      where: { id, userId, status: "ACTIVE", deletedAt: null },
      select: {
        id: true,
        parentId: true,
      },
    });

    if (!message) {
      throw new ApiError(400, "Invalid Id");
    }

    // Traverse the long tree: msg 1 -> msg 2 -> msg 3 -> ... -> msg n
    const descendantIds = await this.getAllDescendantMessageIds(message.id);
    const allTargetIds = [message.id, ...descendantIds];

    await this.inactivateMessagesAndRemoveFiles(allTargetIds);

    return message;
  },

  async pinConversation(id: string, userId: string, isPinned: boolean) {
    const pinnedCount = await prisma.conversation.count({
      where: { userId, isPinned: true, status: Status.ACTIVE },
    });

    if (isPinned && pinnedCount >= appConfig.conversations.maxPinConversation) {
      throw new ApiError(400, "Max limit reached");
    }
    try {
      await prisma.conversation.update({
        where: { id, userId },
        data: { isPinned },
        select: {
          id: true,
        },
      });
    } catch {
      throw new ApiError(400, "Invalid Id");
    }
  },

  async conversationShareOptions() {
    return Object.values(ConversationShareType).map((v) => ({
      value: v,
      label: v.charAt(0).toUpperCase() + v.slice(1).toLowerCase().replaceAll("_", " "),
    }));
  },

  async shareConversation(data: conversationShareInput, userId: string) {
    const conversation = await prisma.conversation.findFirst({
      where: { id: data.id, userId },
      select: {
        id: true,
      },
    });

    if (!conversation) {
      throw new ApiError(400, "Invalid id");
    }

    const share = await prisma.conversationShare.upsert({
      where: { conversationId: conversation.id },
      update: {
        type: data.type,
        userMails: data.type === ConversationShareType.SPECIFIC_USER ? data.userMails || [] : [],
        createdBy: userId,
      },
      create: {
        conversationId: conversation.id,
        type: data.type,
        userMails: data.type === ConversationShareType.SPECIFIC_USER ? data.userMails || [] : [],
        createdBy: userId,
      },
      select: { id: true },
    });

    return share;
  },

  async getShareConversation({
    id,
    conversationId,
    userId,
  }: {
    id?: string;
    conversationId?: string;
    userId?: string;
  }) {
    let whereCondition: Prisma.ConversationShareWhereInput = {};

    if (id) {
      whereCondition = { id };
    } else if (conversationId) {
      whereCondition = { conversationId };
    } else {
      throw new ApiError(404, "Shared conversation not found.");
    }

    let share: {
      type: ConversationShareType;
      userMails: string[];
      conversation: { id: string; name: string; userId: string } | null;
    } | null = null;

    try {
      share = await prisma.conversationShare.findFirst({
        where: {
          ...whereCondition,
          conversation: {
            status: Status.ACTIVE,
          },
        },
        select: {
          type: true,
          userMails: true,
          conversation: {
            select: {
              id: true,
              name: true,
              userId: true,
            },
          },
        },
      });
    } catch {
      throw new ApiError(404, "Shared conversation not found.");
    }

    if (!share || !share.conversation) {
      throw new ApiError(404, "Shared conversation not found.");
    }

    // Allow owner full access
    if (userId && userId === share.conversation.userId) {
      return share.conversation;
    }

    if (share.type === ConversationShareType.RESTRICTED) {
      throw new ApiError(404, "Shared conversation not found.");
    }

    if (share.type === ConversationShareType.SPECIFIC_USER) {
      await verifySpecificUserAccess(userId, share.userMails);
    }

    return share.conversation;
  },

  async getAttachment(attachmentId: string, userId?: string) {
    const attachment = await prisma.messageAttachment.findFirst({
      where: {
        id: attachmentId,
        conversationMessage: {
          status: "ACTIVE",
          deletedAt: null,
          conversation: {
            status: Status.ACTIVE,
            deletedAt: null,
          },
        },
      },
      include: {
        conversationMessage: {
          select: {
            userId: true,
            conversationId: true,
            conversation: {
              select: {
                id: true,
                userId: true,
                conversationShare: true,
              },
            },
          },
        },
      },
    });

    if (!attachment) {
      throw new ApiError(404, "Attachment not found");
    }

    const conversation = attachment.conversationMessage.conversation;

    // Owner has full access
    if (userId && userId === conversation.userId) {
      // Owner allowed
    } else {
      // Check conversation share settings
      const share = conversation.conversationShare;
      if (!share) {
        throw new ApiError(403, "Permission denied");
      }

      if (share.type === ConversationShareType.PUBLIC) {
        // Public conversation allowed
      } else if (share.type === ConversationShareType.SPECIFIC_USER) {
        await verifySpecificUserAccess(userId, share.userMails);
      } else {
        throw new ApiError(403, "Permission denied");
      }
    }

    // Verify file exists on disk
    if (!fs.existsSync(attachment.path)) {
      throw new ApiError(404, "File not found on disk");
    }

    return attachment;
  },

  async saveMessage(
    data: SaveMessageInput,
    db: Prisma.TransactionClient | typeof prisma = prisma,
  ) {
    const createdMessage = await db.conversationMessages.create({
      data: {
        conversationId: data.conversationId,
        userId: data.userId,
        providerId: data.providerId,
        modelId: data.modelId,
        role: data.role,
        message: data.message,
        parentId: data.parentId || null,
        status: data.status || "ACTIVE",
        isError: data.isError || false,
        toolCalls: data.toolCall
          ? {
              create: {
                conversationId: data.conversationId,
                toolType: data.toolCall.toolType,
                toolRequest: data.toolCall.toolRequest,
                toolResponse: data.toolCall.toolResponse,
                isError: data.toolCall.isError || false,
              },
            }
          : undefined,
        tokenUsage: data.tokenUsage
          ? {
              create: {
                userId: data.userId,
                modelId: data.modelId,
                promptTokens: data.tokenUsage.promptTokens || 0,
                outputTokens: data.tokenUsage.completionTokens || 0,
                totalTokens: data.tokenUsage.totalTokens || 0,
              },
            }
          : undefined,
        attachments:
          data.attachments && data.attachments.length > 0
            ? {
                create: data.attachments,
              }
            : undefined,
      },
      select: {
        id: true,
        message: true,
        role: true,
        modelId: true,
        isError: true,
        attachments: true,
      },
    });

    try {
      await db.conversation.update({
        where: { id: data.conversationId },
        data: { updatedAt: new Date() },
      });
    } catch {}

    return createdMessage;
  },

  async saveToolExecutions(
    params: SaveToolExecutionsParams,
    client: Prisma.TransactionClient | typeof prisma = prisma,
  ): Promise<string | undefined> {
    const runInTx = async (tx: Prisma.TransactionClient | typeof prisma) => {
      let parentId = params.lastMessageId;

      if (parentId === undefined) {
        const lastMessage = await tx.conversationMessages.findFirst({
          where: {
            conversationId: params.conversationId,
            deletedAt: null,
            ...(params.status === "ACTIVE" ? { status: "ACTIVE" } : {}),
          },
          skip: params.triggerRole === "SYSTEM" ? 0 : 1,
          orderBy: { createdAt: "desc" },
          select: { id: true },
        });
        parentId = lastMessage ? lastMessage.id : null;
      }

      const triggerMsg = await this.saveMessage(
        {
          conversationId: params.conversationId,
          userId: params.userId,
          providerId: params.providerId,
          modelId: params.modelId,
          role: params.triggerRole || "ASSISTANT",
          message: params.triggerContent ?? "",
          parentId: parentId,
          status: params.status || "DRAFT",
          tokenUsage: params.triggerUsage,
        },
        tx,
      );

      parentId = triggerMsg.id;

      for (const tool of params.tools) {
        const toolMsg = await this.saveMessage(
          {
            conversationId: params.conversationId,
            userId: params.userId,
            providerId: params.providerId,
            modelId: params.modelId,
            role: "TOOL",
            message: tool.response,
            parentId,
            status: params.status || "DRAFT",
            toolCall: {
              toolType: tool.name,
              toolRequest: tool.args,
              toolResponse: tool.response,
              isError: tool.isError || false,
            },
            tokenUsage: tool.tokenUsage,
          },
          tx,
        );
        parentId = toolMsg.id;
      }

      return parentId || undefined;
    };

    if ("$transaction" in client) {
      return await client.$transaction(async (tx) => runInTx(tx));
    }
    return await runInTx(client);
  },

  // Safely deletes physical files on disk for the given attachments
  async removeAttachmentFilesSafely(attachmentIds: string[], excludeMessageIds: string[] = []) {
    if (!attachmentIds.length) return;

    const attachments = await prisma.messageAttachment.findMany({
      where: { id: { in: attachmentIds } },
      select: { id: true, path: true },
    });

    for (const att of attachments) {
      if (!att.path) continue;

      // Check if any other active attachment references this file path
      const otherActiveUsage = await prisma.messageAttachment.findFirst({
        where: {
          path: att.path,
          id: { notIn: attachmentIds },
          conversationMessage: {
            status: "ACTIVE",
            deletedAt: null,
            ...(excludeMessageIds.length > 0 ? { id: { notIn: excludeMessageIds } } : {}),
          },
        },
      });

      if (!otherActiveUsage && fs.existsSync(att.path)) {
        try {
          fs.unlinkSync(att.path);
        } catch (e) {
          logger.error(`Failed to delete file from disk: ${att.path}`, e);
        }
      }
    }

    // Delete attachment records from DB
    await prisma.messageAttachment.deleteMany({
      where: { id: { in: attachmentIds } },
    });
  },

  // Recursively finds all descendant message IDs across all branches
  async getAllDescendantMessageIds(messageId: string): Promise<string[]> {
    const allDescendantIds: string[] = [];
    let currentParentIds = [messageId];
    const visited = new Set<string>([messageId]);

    while (currentParentIds.length > 0) {
      const children = await prisma.conversationMessages.findMany({
        where: {
          parentId: { in: currentParentIds },
          deletedAt: null,
        },
        select: { id: true },
      });

      if (!children.length) break;

      const nextLevelIds: string[] = [];
      for (const child of children) {
        if (!visited.has(child.id)) {
          visited.add(child.id);
          nextLevelIds.push(child.id);
          allDescendantIds.push(child.id);
        }
      }

      currentParentIds = nextLevelIds;
    }

    return allDescendantIds;
  },

  // Inactivates a set of messages and properly removes all their attachment files from disk
  async inactivateMessagesAndRemoveFiles(messageIds: string[]) {
    if (!messageIds.length) return;

    const attachments = await prisma.messageAttachment.findMany({
      where: { conversationMessageId: { in: messageIds } },
      select: { id: true },
    });

    const attachmentIds = attachments.map((a) => a.id);
    if (attachmentIds.length > 0) {
      await this.removeAttachmentFilesSafely(attachmentIds, messageIds);
    }

    await prisma.conversationMessages.updateMany({
      where: { id: { in: messageIds } },
      data: {
        status: "INACTIVE",
        deletedAt: new Date(),
      },
    });
  },
};
