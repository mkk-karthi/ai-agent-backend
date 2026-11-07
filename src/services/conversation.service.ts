import fs from "fs";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/api-error";
import type { PaginationType } from "../modules/common.schema";
import { ConversationShareType, Status, Prisma, type MessageAttachment } from "@prisma/client";
import type {
  chatInput,
  conversationShareInput,
  createConversationInput,
} from "../modules/conversation.schema";
import { env } from "../config/env";
import { appConfig } from "../config/app.config";
import { AiService } from "./ai.service";
import type { GenerateOptions } from "../types/ai.types";
import logger from "../utils/logger";
import { APIError } from "openai";
import {
  extractFileContent,
  formatFileContext,
  formatFileOutline,
  LARGE_DOCUMENT_CHAR_THRESHOLD,
} from "../utils/file-parser";
import { resolveUserGeoContext, buildSystemPrompt, GeoHint } from "../utils/geo-context";
import { validateAgentSubmission } from "../utils/agent-validator";

interface streamChatProps extends chatInput {
  type: "generate" | "edit" | "retry";
  userId: string;
  files?: Express.Multer.File[];
  timezone?: string;
  locale?: string;
  geoHint?: GeoHint;
  onChunk: (type: string, text: string) => void;
  onStart: () => void;
  onEnd: () => void;
}

const MAX_HISTORY_MESSAGES = appConfig.conversations.maxHistoryMessages;

export const conversationService = {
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

  // Inactivates a set of messages and properly removes all their attachment files from disk.
  async inactivateMessagesAndRemoveFiles(messageIds: string[]) {
    if (!messageIds.length) return;

    // Find all attachments of these messages
    const attachments = await prisma.messageAttachment.findMany({
      where: { conversationMessageId: { in: messageIds } },
      select: { id: true },
    });

    const attachmentIds = attachments.map((a) => a.id);
    if (attachmentIds.length > 0) {
      await this.removeAttachmentFilesSafely(attachmentIds, messageIds);
    }

    // Mark messages inactive and soft delete
    await prisma.conversationMessages.updateMany({
      where: { id: { in: messageIds } },
      data: {
        status: "INACTIVE",
        deletedAt: new Date(),
      },
    });
  },

  async saveMessage(
    data: {
      conversationId: string;
      userId: string;
      providerId: number;
      modelId: number;
      role: "SYSTEM" | "USER" | "ASSISTANT" | "TOOL";
      message: string;
      parentId?: string | null;
      status?: "ACTIVE" | "DRAFT";
      isError?: boolean;
      toolCall?: {
        toolType: string;
        toolRequest: string;
        toolResponse: string;
        isError?: boolean;
      };
      tokenUsage?: {
        promptTokens?: number;
        completionTokens?: number;
        totalTokens?: number;
      };
      attachments?: Array<{
        originalName: string;
        storedName: string;
        mimeType: string;
        size: number;
        path: string;
        extractedText?: string | null;
      }>;
    },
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
    params: {
      conversationId: string;
      userId: string;
      providerId: number;
      modelId: number;
      lastMessageId?: string | null;
      triggerRole?: "ASSISTANT" | "SYSTEM";
      triggerContent?: string;
      triggerUsage?: {
        promptTokens?: number;
        completionTokens?: number;
        totalTokens?: number;
      };
      status?: "ACTIVE" | "DRAFT";
      tools: Array<{
        name: string;
        args: string;
        response: string;
        isError?: boolean;
        tokenUsage?: {
          promptTokens?: number;
          completionTokens?: number;
          totalTokens?: number;
        };
      }>;
    },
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

  async logAIError(params: {
    conversationId?: string;
    userId: string;
    providerId: number;
    modelId: number;
    errorMessage: string;
    status?: "ACTIVE" | "DRAFT";
    parentId?: string | null;
  }): Promise<void> {
    if (!params.conversationId) return;

    try {
      let parentId = params.parentId;
      if (!parentId) {
        const last = await prisma.conversationMessages.findFirst({
          where: {
            conversationId: params.conversationId,
            userId: params.userId,
          },
          orderBy: { createdAt: "desc" },
          select: { id: true },
        });
        parentId = last ? last.id : null;
      }

      await this.saveMessage({
        conversationId: params.conversationId,
        userId: params.userId,
        providerId: params.providerId,
        modelId: params.modelId,
        role: "ASSISTANT",
        message: params.errorMessage,
        parentId,
        status: params.status || "DRAFT",
        isError: true,
      });
    } catch (dbError) {
      logger.error("Failed to log error to conversationMessages:", dbError);
    }
  },

  async streamChat({
    type,
    prompt,
    modelId,
    conversationId,
    userId,
    id,
    attachmentIds,
    files,
    timezone,
    locale,
    geoHint,
    onStart,
    onChunk,
    onEnd,
  }: streamChatProps) {
    const cleanupUploadedFiles = () => {
      if (files && files.length > 0) {
        for (const file of files) {
          if (fs.existsSync(file.path)) {
            try {
              fs.unlinkSync(file.path);
            } catch {}
          }
        }
      }
    };

    // Parse files
    const parsedAttachments: {
      file: Express.Multer.File;
      extractedText: string;
    }[] = [];
    let retainedAttachments: MessageAttachment[] = [];
    let hasStreamStarted = false;

    try {
      let conversationMessage: any = null;

      if (type === "edit" || type === "retry") {
        if (!id) {
          throw new ApiError(400, "Message ID is required for editing");
        }

        // Find the target USER prompt to edit
        const targetMessage = await prisma.conversationMessages.findFirst({
          where: {
            id,
            conversationId,
            userId,
            role: type === "edit" ? "USER" : { in: ["ASSISTANT", "USER"] },
            status: "ACTIVE",
            deletedAt: null,
          },
          include: {
            attachments: true,
          },
        });

        if (!targetMessage) {
          throw new ApiError(400, "User prompt to edit not found");
        }

        // Properly remove all child messages and their files
        const descendantIds = await this.getAllDescendantMessageIds(targetMessage.id);

        if (type === "retry" && targetMessage.role === "ASSISTANT") {
          descendantIds.push(targetMessage.id);
        }

        if (descendantIds.length > 0) {
          await this.inactivateMessagesAndRemoveFiles(descendantIds);
        }

        if (type === "edit") {
          modelId = modelId || targetMessage.modelId;

          // Handle existing attachments vs removed attachments
          const existingAttachments = targetMessage.attachments || [];
          const keptAttachmentIds = new Set(attachmentIds || []);
          const attachmentsToRemove = existingAttachments.filter(
            (att) => !keptAttachmentIds.has(att.id),
          );
          retainedAttachments = existingAttachments.filter((att) => keptAttachmentIds.has(att.id));

          if (attachmentsToRemove.length > 0) {
            await this.removeAttachmentFilesSafely(attachmentsToRemove.map((a) => a.id));
          }
          conversationMessage = targetMessage;
        } else {
          // Retrieve the last message
          const parentMessage = await prisma.conversationMessages.findFirst({
            where: {
              conversationId,
              userId,
              role: "USER",
              status: "ACTIVE",
              deletedAt: null,
            },
            orderBy: { createdAt: "desc" },
            include: { attachments: true },
          });
          if (!parentMessage) {
            throw new ApiError(400, "Prompt for retry not found");
          }

          prompt = parentMessage.message;
          modelId = parentMessage.modelId;
          conversationMessage = parentMessage;
        }
      }
      // Normal generation (new user message)

      // Deduplicate uploaded files by file name
      const seenFileNames = new Set<string>(
        retainedAttachments.map((a) => a.originalName.toLowerCase().trim()),
      );
      const uniqueNewFiles: Express.Multer.File[] = [];

      if (files && files.length > 0) {
        for (const file of files) {
          const normalizedName = file.originalname.toLowerCase().trim();
          if (seenFileNames.has(normalizedName)) {
            if (fs.existsSync(file.path)) {
              try {
                fs.unlinkSync(file.path);
              } catch {}
            }
          } else {
            seenFileNames.add(normalizedName);
            uniqueNewFiles.push(file);
          }
        }
      }

      // Initialize AI provider
      const aiProvider = new AiService(modelId, userId);
      const { providerId } = await aiProvider.init();

      for (const file of uniqueNewFiles) {
        const extractedText = await extractFileContent(
          file.path,
          file.mimetype,
          file.originalname,
          conversationId,
          userId,
          modelId,
          aiProvider,
        );
        parsedAttachments.push({ file, extractedText });
      }

      if (!conversationMessage) {
        // Fetch last message to set parentId
        const lastMessage = await prisma.conversationMessages.findFirst({
          where: { conversationId, status: "ACTIVE", deletedAt: null },
          orderBy: { createdAt: "desc" },
          select: { id: true },
        });

        // Create user message with all attachments in a single batch
        conversationMessage = await this.saveMessage({
          conversationId,
          userId,
          providerId,
          modelId,
          role: "USER",
          message: prompt,
          parentId: lastMessage ? lastMessage.id : null,
          attachments: parsedAttachments.map((item) => ({
            originalName: item.file.originalname,
            storedName: item.file.filename,
            mimeType: item.file.mimetype,
            size: item.file.size,
            path: item.file.path,
            extractedText: item.extractedText,
          })),
        });
      } else if (type === "edit") {
        // Update edited user message and insert newly uploaded attachments
        conversationMessage = await prisma.conversationMessages.update({
          where: { id: conversationMessage.id },
          data: {
            message: prompt,
            modelId,
            attachments:
              parsedAttachments.length > 0
                ? {
                    create: parsedAttachments.map((item) => ({
                      originalName: item.file.originalname,
                      storedName: item.file.filename,
                      mimeType: item.file.mimetype,
                      size: item.file.size,
                      path: item.file.path,
                      extractedText: item.extractedText,
                    })),
                  }
                : undefined,
          },
          include: {
            attachments: true,
          },
        });

        if (retainedAttachments.length > 0) {
          conversationMessage.attachments = [
            ...retainedAttachments,
            ...(conversationMessage.attachments || []),
          ];
        }
      }

      // Fetch history for AI context
      const conversationMessages = await prisma.conversationMessages.findMany({
        where: {
          conversationId,
          status: "ACTIVE",
          role: { in: ["USER", "ASSISTANT"] },
          isError: false,
          deletedAt: null,
        },
        select: {
          id: true,
          message: true,
          role: true,
          attachments: {
            select: {
              id: true,
              originalName: true,
              mimeType: true,
              size: true,
              extractedText: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: MAX_HISTORY_MESSAGES,
      });

      conversationMessages.reverse();

      let hasLargeAttachment = false;
      const history: GenerateOptions["messages"] = conversationMessages.map((v: any) => {
        let content = v.message;
        if (v.attachments && v.attachments.length > 0) {
          const fileContexts = v.attachments
            .filter((att: any) => att.extractedText)
            .map((att: any) => {
              const textLen = (att.extractedText || "").length;
              if (textLen > LARGE_DOCUMENT_CHAR_THRESHOLD) {
                hasLargeAttachment = true;
                return formatFileOutline(
                  att.id,
                  att.originalName,
                  att.mimeType,
                  att.size || textLen,
                  att.extractedText,
                );
              }
              return formatFileContext(att.originalName, att.mimeType, att.extractedText);
            })
            .join("\n\n");
          if (fileContexts) {
            content = `${content}\n\n${fileContexts}`;
          }
        }
        return {
          role: v.role.toLowerCase() as GenerateOptions["messages"][0]["role"],
          content,
        };
      });

      // Streaming starts NOW
      hasStreamStarted = true;
      onStart();

      const userGeoContext = resolveUserGeoContext({
        timezone,
        locale,
        geoHint,
      });

      const systemPrompt = buildSystemPrompt(userGeoContext, hasLargeAttachment);

      let agentSystemPrompt: string | undefined;
      try {
        const conv = await prisma.conversation.findUnique({
          where: { id: conversationId },
          select: {
            agentId: true,
            agent: {
              select: {
                systemPrompt: true,
                status: true,
                deletedAt: true,
                tool: {
                  select: {
                    status: true,
                    deletedAt: true,
                  },
                },
              },
            },
          },
        });
        if (
          conv?.agent?.systemPrompt &&
          conv.agent.status === "ACTIVE" &&
          conv.agent.deletedAt === null &&
          conv.agent.tool.status === "ACTIVE" &&
          conv.agent.tool.deletedAt === null
        ) {
          agentSystemPrompt = conv.agent.systemPrompt;
        }
      } catch (err) {
        logger.warn("Failed to fetch agent system prompt for conversation", err);
      }

      let content = "";
      try {
        const responseStream = await aiProvider.stream({
          agentSystemPrompt,
          systemPrompt,
          tools: {
            webSearch: true,
            attachmentSearch: hasLargeAttachment,
          },
          messages: history,
          temperature: 0.7,
          maxTokens: 4096,
          lastMessageId: conversationMessage.id,
          conversationId,
          onChunk: (chunk: string) => {
            if (chunk) {
              onChunk("stream", chunk);
              content += chunk;
            }
          },
        });

        if (responseStream) {
          await this.saveMessage({
            conversationId,
            userId,
            providerId,
            modelId,
            role: "ASSISTANT",
            message: responseStream.content,
            parentId: responseStream.lastMessageId,
            tokenUsage: responseStream.usage,
          });
        }
        onEnd();
      } catch (streamError) {
        logger.error("AI streaming error", streamError);
        // Error occurred DURING streaming: DO NOT delete files!
        if (streamError instanceof APIError) {
          onChunk(
            "error",
            JSON.stringify({
              status: streamError.status,
              message: "An error occurred during streaming",
            }),
          );
        } else if (streamError instanceof ApiError) {
          onChunk(
            "error",
            JSON.stringify({
              status: streamError.status,
              message: streamError.message,
            }),
          );
        } else {
          onChunk("error", JSON.stringify({ status: 500, message: "Internal server error" }));
        }
        onEnd();
      }
    } catch (preStreamError) {
      // Error occurred BEFORE streaming started: clean up uploaded files immediately
      if (!hasStreamStarted) {
        cleanupUploadedFiles();
      }
      throw preStreamError;
    }
  },

  async createConversation(data: createConversationInput, userId: string) {
    let agentDetails: any = null;
    if (data.agentId) {
      agentDetails = await validateAgentSubmission(
        data.agentId,
        data.agentSubmittedDetails as Record<string, unknown> | undefined,
      );
    }

    const aiProvider = new AiService(data.modelId, userId);
    const { providerId } = await aiProvider.init();

    let titleContent = data.name?.trim();
    let convertationTitle: any = null;

    if (!titleContent && data.agentId && agentDetails) {
      let firstVal = "";
      if (data.agentSubmittedDetails && typeof data.agentSubmittedDetails === "object") {
        const values = Object.values(data.agentSubmittedDetails).filter(
          (v) => v !== null && v !== undefined && String(v).trim().length > 0,
        );
        if (values.length > 0) {
          firstVal = String(values[0]).trim();
        }
      }
      titleContent = firstVal ? `${agentDetails.name} — ${firstVal}` : agentDetails.name;
      if (titleContent && titleContent.length > 30) {
        titleContent = titleContent.slice(0, 30);
      }
    }

    if (!titleContent) {
      if (data.prompt.length <= 30) {
        titleContent = data.prompt;
      } else {
        try {
          convertationTitle = await aiProvider.generate({
            messages: [
              {
                role: "user",
                content:
                  `Generate a short conversation title (3 to 6 words) based on: \n"""${data.prompt}"""\n\nRules: Required 3-6 words, no quotes, no markdown, do not start with Title:.`.trim(),
              },
            ],
            temperature: 0.3,
            maxTokens: 100,
          });

          titleContent = (convertationTitle?.content || "")
            .trim()
            .replace(/^["']|["']$/g, "")
            .replace(/^title:\s*/i, "")
            .replace(/[#*`]/g, "")
            .trim();
        } catch (err) {
          logger.warn("Failed to generate title via AI, using fallback", err);
        }
      }

      if (!titleContent) {
        titleContent = data.prompt.slice(0, 30);
      }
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

      return conv;
    });

    return conversation;
  },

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
    let whereCondition = {};

    if (id) {
      whereCondition = { id };
    } else if (conversationId) {
      whereCondition = { conversationId };
    } else {
      throw new ApiError(400, "Not fount");
    }

    try {
      var share = await prisma.conversationShare.findFirst({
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
      throw new ApiError(400, "Not fount");
    }

    if (!share || !share.conversation) {
      throw new ApiError(400, "Not fount");
    }

    // Allow owner full access
    if (userId && userId === share.conversation.userId) {
      return share.conversation;
    }

    if (share.type === ConversationShareType.RESTRICTED) {
      throw new ApiError(400, "Not fount");
    }

    if (share.type === ConversationShareType.SPECIFIC_USER) {
      if (!userId) throw new ApiError(403, "Permission denied");

      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { email: true },
      });

      if (!user) throw new ApiError(403, "Permission denied");

      const userEmail = user.email.toLowerCase().trim();
      const hasAccess = share.userMails?.some((mail) => mail.toLowerCase().trim() === userEmail);

      if (!hasAccess) {
        throw new ApiError(403, "Permission denied");
      }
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
        if (!userId) {
          throw new ApiError(401, "Unauthorized");
        }
        const user = await prisma.user.findUnique({
          where: { id: userId },
          select: { email: true },
        });
        if (!user) {
          throw new ApiError(403, "Permission denied");
        }
        const userEmail = user.email.toLowerCase().trim();
        const hasAccess = share.userMails?.some((mail) => mail.toLowerCase().trim() === userEmail);
        if (!hasAccess) {
          throw new ApiError(403, "Permission denied");
        }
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
};
