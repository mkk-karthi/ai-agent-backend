import fs from "fs";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/api-error";
import { APIError } from "openai";
import { appConfig } from "../config/app.config";
import { AiService } from "./ai.service";
import logger from "../utils/logger";
import {
  formatFileContext,
  formatFileOutline,
  LARGE_DOCUMENT_CHAR_THRESHOLD,
  parseFilesConcurrently,
} from "../utils/file-parser";
import { resolveUserGeoContext, buildSystemPrompt } from "../utils/geo-context";
import { estimateTokenUsage } from "../utils/token-calculator";
import { isAbortLikeError } from "../utils/request";
import { conversationService } from "./conversation.service";
import type { GenerateOptions } from "../types/ai.types";
import type { ExecuteBackgroundStreamParams, StreamChatProps } from "../types/stream.types";
import type { MessageAttachment } from "@prisma/client";
import { redisClient } from "../config/redis";

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted) || isAbortLikeError(error);
}

function formatStreamError(error: unknown): string {
  let status = 500;
  let message = "Something went wrong while generating a response. Please try again.";

  if (error instanceof ApiError) {
    status = error.status;
    message = error.message;
  } else if (error instanceof APIError) {
    status = error.status || 500;
    if (status === 429) {
      message = "The AI service is currently busy. Please try again in a moment.";
    } else if (status === 401 || status === 403) {
      message = "The AI provider is currently unavailable. Please contact support.";
    } else if (status === 408 || status === 504) {
      message = "The request timed out. Please try again.";
    }
  }

  return JSON.stringify({ status, message });
}

function isRedisAvailable(): boolean {
  return (
    !redisClient.status || redisClient.status === "ready" || redisClient.status === "connecting"
  );
}

function logPipelineErrors(
  results: Array<[Error | null, unknown]> | null,
  context: string,
  conversationId: string,
) {
  if (!results) return;
  for (const [cmdErr] of results) {
    if (cmdErr) {
      logger.warn(
        `[StreamPubSub] Redis pipeline error during ${context} for ${conversationId}:`,
        cmdErr,
      );
    }
  }
}

function abortLocalStream(conversationId: string, source: string): boolean {
  const controller = activeStreams.get(conversationId);
  if (!controller) return false;
  logger.info(
    `[Worker ${process.pid}] Aborting stream via ${source} for conversation ${conversationId}`,
  );
  controller.abort();
  activeStreams.delete(conversationId);
  return true;
}

const MAX_HISTORY_MESSAGES = appConfig.conversations.maxHistoryMessages;

// Active in-memory abort controllers keyed by conversationId
const activeStreams = new Map<string, AbortController>();

// Per-conversation sequential Promise queue for ordered Redis chunk operations
const streamAppendQueues = new Map<string, Promise<void>>();

/**
 * Service to handle Redis Pub/Sub for cross-worker & multi-instance streaming & aborts
 */
export const streamPubSubService = {
  init() {
    try {
      const redisSub = redisClient.duplicate();
      redisSub.on("error", (err) => {
        logger.warn("[StreamPubSub] Redis subscriber warning:", err?.message || err);
      });
      redisSub.on("connect", async () => {
        try {
          await redisSub.subscribe(appConfig.stream.redisStopChannel);
          logger.info("[StreamPubSub] Subscribed to Redis STOP_STREAM channel");
        } catch (subErr) {
          logger.warn("[StreamPubSub] Failed to subscribe to Redis STOP_STREAM channel:", subErr);
        }
      });
      redisSub.on("message", (channel, message) => {
        if (channel === appConfig.stream.redisStopChannel) {
          try {
            const data = JSON.parse(message);
            if (data?.conversationId) {
              abortLocalStream(data.conversationId, "Redis pubsub");
            }
          } catch (err) {
            logger.warn("[StreamPubSub] Failed to parse message:", err);
          }
        }
      });
    } catch (err) {
      logger.warn("[StreamPubSub] Redis subscriber setup skipped:", err);
    }
  },

  async broadcastStop(conversationId: string): Promise<void> {
    if (redisClient.status === "ready") {
      try {
        const statusKey = `${appConfig.stream.statusKeyPrefix}${conversationId}`;
        const pubsubChannel = `${appConfig.stream.pubsubChannelPrefix}${conversationId}`;

        const pipeline = redisClient.pipeline();
        pipeline.set(statusKey, "stopped", "EX", appConfig.stream.ttlSeconds);
        pipeline.publish(pubsubChannel, JSON.stringify({ type: "stopped", text: "" }));
        pipeline.publish(
          appConfig.stream.redisStopChannel,
          JSON.stringify({
            type: "STOP_STREAM",
            conversationId,
            sourceProcessId: process.pid,
          }),
        );
        await pipeline.exec();
      } catch (err) {
        logger.warn("[StreamPubSub] Failed to broadcast STOP_STREAM to Redis:", err);
      }
    }
  },

  /**
   * Sets stream:status:{convId} to "streaming" with active TTL, initializes/clears stream:data:{convId}.
   */
  async initStreamInRedis(conversationId: string): Promise<void> {
    try {
      streamAppendQueues.delete(conversationId);

      if (!isRedisAvailable()) return;

      const statusKey = `${appConfig.stream.statusKeyPrefix}${conversationId}`;
      const dataKey = `${appConfig.stream.dataKeyPrefix}${conversationId}`;
      const pubsubChannel = `${appConfig.stream.pubsubChannelPrefix}${conversationId}`;

      const pipeline = redisClient.pipeline();
      pipeline.set(statusKey, "streaming", "EX", appConfig.stream.activeTtlSeconds);
      pipeline.del(dataKey);
      pipeline.set(dataKey, "", "EX", appConfig.stream.activeTtlSeconds);
      pipeline.publish(pubsubChannel, JSON.stringify({ type: "start", text: "" }));
      const results = await pipeline.exec();
      logPipelineErrors(results, "init", conversationId);
    } catch (err: any) {
      logger.warn(
        `[StreamPubSub] Failed to init stream in Redis for ${conversationId}:`,
        err?.message || err,
      );
    }
  },

  /**
   * Appends chunk to stream:data:{convId} and publishes JSON { type: "stream", text: chunk }
   * to stream:pubsub:{convId}. Uses a sequential queue and atomic pipeline to guarantee token order.
   */
  async appendStreamChunk(conversationId: string, chunk: string): Promise<void> {
    if (!chunk) return;
    try {
      const prevQueue = streamAppendQueues.get(conversationId) || Promise.resolve();
      const nextTask = prevQueue
        .then(async () => {
          try {
            if (!isRedisAvailable()) return;

            const dataKey = `${appConfig.stream.dataKeyPrefix}${conversationId}`;
            const pubsubChannel = `${appConfig.stream.pubsubChannelPrefix}${conversationId}`;

            const pipeline = redisClient.pipeline();
            pipeline.append(dataKey, chunk);
            pipeline.publish(pubsubChannel, JSON.stringify({ type: "stream", text: chunk }));
            const results = await pipeline.exec();
            logPipelineErrors(results, "append", conversationId);
          } catch (err: any) {
            logger.warn(
              `[StreamPubSub] Redis appendStreamChunk failed for ${conversationId}:`,
              err?.message || err,
            );
          }
        })
        .catch((err: any) => {
          logger.warn(
            `[StreamPubSub] Unexpected error in append queue for ${conversationId}:`,
            err?.message || err,
          );
        });

      streamAppendQueues.set(conversationId, nextTask);
      await nextTask;
    } catch (err: any) {
      logger.warn(
        `[StreamPubSub] appendStreamChunk outer error for ${conversationId}:`,
        err?.message || err,
      );
    }
  },

  /**
   * Sets status, sets TTL on both stream:data:{convId} and stream:status:{convId},
   * and publishes { type: status, text: errorText || "" } to stream:pubsub:{convId}.
   */
  async finalizeStreamInRedis(
    conversationId: string,
    status: "done" | "stopped" | "error",
    errorText?: string,
  ): Promise<void> {
    try {
      const finalStatus = status === "done" ? "end" : status;
      const pendingQueue = streamAppendQueues.get(conversationId);
      if (pendingQueue) {
        try {
          await pendingQueue;
        } catch {}
      }
      streamAppendQueues.delete(conversationId);

      if (!isRedisAvailable()) return;

      const statusKey = `${appConfig.stream.statusKeyPrefix}${conversationId}`;
      const dataKey = `${appConfig.stream.dataKeyPrefix}${conversationId}`;
      const pubsubChannel = `${appConfig.stream.pubsubChannelPrefix}${conversationId}`;

      const payload = JSON.stringify({ type: finalStatus, text: errorText || "" });

      const pipeline = redisClient.pipeline();
      pipeline.set(statusKey, finalStatus, "EX", appConfig.stream.ttlSeconds);
      pipeline.expire(dataKey, appConfig.stream.ttlSeconds);
      pipeline.publish(pubsubChannel, payload);
      const results = await pipeline.exec();
      logPipelineErrors(results, "finalize", conversationId);
    } catch (err: any) {
      logger.warn(
        `[StreamPubSub] Failed to finalize stream in Redis for ${conversationId}:`,
        err?.message || err,
      );
    }
  },

  /**
   * Retrieves current stream status from Redis
   */
  async getStreamStatus(conversationId: string): Promise<string | null> {
    if (!conversationId) return null;
    try {
      if (!isRedisAvailable()) return null;

      const statusKey = `${appConfig.stream.statusKeyPrefix}${conversationId}`;
      return await redisClient.get(statusKey);
    } catch (err: any) {
      logger.warn(
        `[StreamPubSub] Failed to get stream status for ${conversationId}:`,
        err?.message || err,
      );
      return null;
    }
  },

  /**
   * Retrieves accumulated stream text from Redis
   */
  async getAccumulatedStreamData(conversationId: string): Promise<string> {
    if (!conversationId) return "";
    try {
      if (!isRedisAvailable()) return "";

      const dataKey = `${appConfig.stream.dataKeyPrefix}${conversationId}`;
      const data = await redisClient.get(dataKey);
      return data || "";
    } catch (err: any) {
      logger.warn(
        `[StreamPubSub] Failed to get accumulated stream data for ${conversationId}:`,
        err?.message || err,
      );
      return "";
    }
  },

  /**
   * Retrieves both accumulated stream text and current status for reconnect
   */
  async getStreamState(conversationId: string): Promise<{
    accumulatedText: string;
    status: string | null;
  }> {
    const [accumulatedText, status] = await Promise.all([
      this.getAccumulatedStreamData(conversationId),
      this.getStreamStatus(conversationId),
    ]);
    return {
      accumulatedText,
      status,
    };
  },

  /**
   * Creates a dedicated duplicate subscriber for a conversation stream
   */
  createStreamSubscriber(conversationId: string) {
    const channel = `${appConfig.stream.pubsubChannelPrefix}${conversationId}`;
    const sub = redisClient.duplicate();
    sub.on("error", (err) => {
      logger.warn(`[StreamSubscriber] Redis subscriber error for ${conversationId}:`, err?.message);
    });
    return { sub, channel };
  },
};

/**
 * Service to manage transactional rollback compensation actions
 */
export const streamRollbackService = {
  createStack() {
    const actions: Array<() => Promise<void> | void> = [];

    return {
      add(action: () => Promise<void> | void) {
        actions.push(action);
      },

      async execute(): Promise<void> {
        while (actions.length > 0) {
          const action = actions.pop();
          if (action) {
            try {
              await action();
            } catch (err) {
              logger.error("[StreamRollback] Compensation action failed:", err);
            }
          }
        }
      },

      clear(): void {
        actions.length = 0;
      },

      get length(): number {
        return actions.length;
      },
    };
  },
};

// Listen for process IPC STOP_STREAM across Node.js cluster workers
if (typeof process.on === "function") {
  process.on("message", (msg: any) => {
    if (msg && msg.type === "STOP_STREAM" && msg.conversationId) {
      abortLocalStream(msg.conversationId, "IPC");
    }
  });
}

// Wire Redis Pub/Sub receiver
streamPubSubService.init();

/**
 * Main stream service containing all streaming, branch cleanup, and rollback methods
 */
export const streamService = {
  // Restores messages inactivated during pre-stream phase on rollback
  async restoreMessages(messageIds: string[]) {
    if (!messageIds.length) return;
    await prisma.conversationMessages.updateMany({
      where: { id: { in: messageIds } },
      data: {
        status: "ACTIVE",
        deletedAt: null,
      },
    });
  },

  // Soft-deletes a newly created message record upon pre-stream failure / early abort
  async softDeleteMessage(messageId: string) {
    if (!messageId) return;
    try {
      await prisma.conversationMessages.update({
        where: { id: messageId },
        data: {
          status: "INACTIVE",
          deletedAt: new Date(),
        },
      });
    } catch (err) {
      logger.warn(`Failed to soft-delete message ${messageId} during rollback:`, err);
    }
  },

  // Unlinks physical files from disk for newly uploaded files, keeping DB attachment entries with extracted text for token calculation
  unlinkNewAttachmentFiles(files: Express.Multer.File[]) {
    for (const file of files) {
      if (file.path && fs.existsSync(file.path)) {
        try {
          fs.unlinkSync(file.path);
        } catch (err) {
          logger.warn(`Failed to unlink file ${file.path}:`, err);
        }
      }
    }
  },

  // Permanently cleans up a newly created message record upon pre-stream failure
  async deleteMessagePermanently(messageId: string) {
    if (!messageId) return;
    try {
      await prisma.messageAttachment.deleteMany({
        where: { conversationMessageId: messageId },
      });
      await prisma.tokenUsage.deleteMany({
        where: { conversationMessageId: messageId },
      });
      await prisma.conversationMessages.delete({
        where: { id: messageId },
      });
    } catch (err) {
      logger.warn(`Failed to permanently delete message ${messageId} during rollback:`, err);
    }
  },

  getActiveStreamIds(): string[] {
    return Array.from(activeStreams.keys());
  },

  // Stops an active stream locally and broadcasts to all other workers/instances via Redis Pub/Sub & Cluster IPC
  async stopStream(conversationId: string, userId?: string): Promise<boolean> {
    if (userId) {
      await conversationService.getConversation(conversationId, userId);
    }

    logger.info(`Stopping stream for conversation ${conversationId}`);

    // Abort local worker immediately if active in this process
    abortLocalStream(conversationId, "local stopStream");

    // Broadcast via Cluster IPC for other local cluster workers
    if (process.send) {
      try {
        process.send({ type: "STOP_STREAM", conversationId });
      } catch (err) {
        logger.warn("Failed to broadcast STOP_STREAM via IPC:", err);
      }
    }

    // Broadcast via Redis Pub/Sub (sets status in Redis, notifies SSE clients, and aborts remote workers)
    await streamPubSubService.broadcastStop(conversationId);

    return true;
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

      await conversationService.saveMessage({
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

  async prepareStreamChat(props: StreamChatProps) {
    let {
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
    } = props;
    const rollback = streamRollbackService.createStack();

    // Track temp files cleanup for rollback if pre-stream fails
    if (files && files.length > 0) {
      rollback.add(() => this.unlinkNewAttachmentFiles(files));
    }

    let retainedAttachments: MessageAttachment[] = [];
    let attachmentsToRemove: MessageAttachment[] = [];
    let descendantIds: string[] = [];

    const abortController = new AbortController();
    activeStreams.set(conversationId, abortController);

    try {
      let conversationMessage: any = null;

      // Handle edit or retry branch manipulation
      if (type === "edit" || type === "retry") {
        if (!id) {
          throw new ApiError(400, "Message ID is required for editing or retrying");
        }

        const targetMessage = await prisma.conversationMessages.findFirst({
          where: {
            id,
            conversationId,
            userId,
            role: type === "edit" ? "USER" : "ASSISTANT",
            status: "ACTIVE",
            deletedAt: null,
          },
          include: {
            attachments: true,
          },
        });

        if (!targetMessage) {
          throw new ApiError(400, "Target message for edit/retry not found");
        }

        descendantIds = await conversationService.getAllDescendantMessageIds(targetMessage.id);
        if (type === "retry") {
          descendantIds.push(targetMessage.id);
        }

        const inactivatedIds = [...descendantIds];
        if (type === "edit") {
          inactivatedIds.push(targetMessage.id);
        }

        // Soft delete messages
        if (inactivatedIds.length > 0) {
          await prisma.conversationMessages.updateMany({
            where: { id: { in: inactivatedIds } },
            data: { status: "INACTIVE", deletedAt: new Date() },
          });

          // Compensation action: restore if pre-stream fails
          rollback.add(async () => {
            await this.restoreMessages(inactivatedIds);
          });
        }

        if (type === "edit") {
          const existingAttachments = targetMessage.attachments || [];
          const keptAttachmentIds = new Set(attachmentIds || []);
          attachmentsToRemove = existingAttachments.filter((att) => !keptAttachmentIds.has(att.id));
          retainedAttachments = existingAttachments.filter((att) => keptAttachmentIds.has(att.id));
        } else {
          // Retry: find the parent user message (prefer direct parentId, fallback to latest active user message)
          let parentMessage = targetMessage.parentId
            ? await prisma.conversationMessages.findFirst({
                where: {
                  id: targetMessage.parentId,
                  conversationId,
                  status: "ACTIVE",
                  deletedAt: null,
                },
                include: { attachments: true },
              })
            : null;

          if (!parentMessage) {
            parentMessage = await prisma.conversationMessages.findFirst({
              where: {
                conversationId,
                role: "USER",
                status: "ACTIVE",
                deletedAt: null,
              },
              orderBy: { createdAt: "desc" },
              include: { attachments: true },
            });
          }

          if (!parentMessage) {
            throw new ApiError(400, "Prompt for retry not found");
          }

          conversationMessage = parentMessage;
          modelId = conversationMessage.modelId;
        }
      }

      // Filter duplicate uploaded files against retained attachments
      const seenFileNames = new Set<string>(
        retainedAttachments.map((a) => a.originalName.toLowerCase().trim()),
      );
      const uniqueNewFiles: Express.Multer.File[] = [];

      if (files && files.length > 0) {
        for (const file of files) {
          const normalizedName = file.originalname.toLowerCase().trim();
          if (seenFileNames.has(normalizedName)) {
            this.unlinkNewAttachmentFiles([file]);
          } else {
            seenFileNames.add(normalizedName);
            uniqueNewFiles.push(file);
          }
        }
      }

      // Initialize AI provider
      const numModelId = Number(modelId);
      const aiProvider = new AiService(numModelId, userId);
      const { providerId } = await aiProvider.init();

      if (abortController.signal.aborted) {
        throw new Error("Stream stopped by user");
      }

      // Bounded concurrent file extraction with graceful fallback
      const parsedResults = await parseFilesConcurrently(
        uniqueNewFiles,
        {
          conversationId,
          userId,
          modelId: numModelId,
          signal: abortController.signal,
          maxConcurrency: 3,
        },
        aiProvider,
      );

      if (abortController.signal.aborted) {
        throw new Error("Stream stopped by user");
      }

      // Create new USER message (if not a retry)
      if (!conversationMessage) {
        const lastMessage = await prisma.conversationMessages.findFirst({
          where: { conversationId, status: "ACTIVE", deletedAt: null },
          orderBy: { createdAt: "desc" },
          select: { id: true },
        });

        const newAttachmentsData = [
          ...retainedAttachments.map((att) => ({
            originalName: att.originalName,
            storedName: att.storedName,
            mimeType: att.mimeType,
            size: att.size,
            path: att.path,
            extractedText: att.extractedText,
          })),
          ...parsedResults.map((item) => ({
            originalName: item.file.originalname,
            storedName: item.file.filename,
            mimeType: item.file.mimetype,
            size: item.file.size,
            path: item.file.path,
            extractedText: item.extractedText,
          })),
        ];

        conversationMessage = await conversationService.saveMessage({
          conversationId,
          userId,
          providerId,
          modelId: numModelId,
          role: "USER",
          message: prompt,
          parentId: lastMessage ? lastMessage.id : null,
          attachments: newAttachmentsData,
        });

        // Compensation action: soft delete created message if pre-stream fails or user stops before stream starts
        const createdMsgId = conversationMessage.id;
        rollback.add(async () => {
          await this.softDeleteMessage(createdMsgId);
          // If stopped before stream starts, unlink newly uploaded files from disk
          this.unlinkNewAttachmentFiles(uniqueNewFiles);
        });
      }

      if (abortController.signal.aborted) {
        throw new Error("Stream stopped by user");
      }

      // Fetch conversation history for AI context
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

      const userGeoContext = resolveUserGeoContext({
        timezone,
        locale,
        geoHint,
      });

      const systemPrompt = buildSystemPrompt(userGeoContext, hasLargeAttachment);

      let agentSystemPrompt: string | undefined;
      let agentTemperature = appConfig.ai.defaultTemperature;
      let agentMaxTokens = appConfig.ai.defaultMaxTokens;

      try {
        const conv = await prisma.conversation.findUnique({
          where: { id: conversationId },
          select: {
            agentId: true,
            agent: {
              where: {
                status: "ACTIVE",
                deletedAt: null,
                tool: {
                  status: "ACTIVE",
                  deletedAt: null,
                },
              },
              select: {
                systemPrompt: true,
                temperature: true,
                maxTokens: true,
                status: true,
                tool: {
                  select: {
                    status: true,
                  },
                },
              },
            },
          },
        });
        if (conv?.agent) {
          agentSystemPrompt = conv.agent.systemPrompt;
          agentTemperature = conv.agent.temperature || agentTemperature;
          agentMaxTokens = conv.agent.maxTokens || agentMaxTokens;
        }
      } catch (err) {
        logger.warn("Failed to fetch agent system prompt for conversation", err);
      }

      // Initialize stream status and chunk buffer in Redis
      await streamPubSubService.initStreamInRedis(conversationId);

      void streamService
        .executeBackgroundStream({
          conversationId,
          userId,
          conversationMessage,
          aiProvider,
          history,
          systemPrompt,
          agentSystemPrompt,
          agentTemperature,
          agentMaxTokens,
          hasLargeAttachment,
          abortController,
          rollback,
          attachmentsToRemove,
          descendantIds,
          providerId,
          numModelId,
        })
        .catch((err) => {
          logger.error(`[Background streamChat error for ${conversationId}]`, err);
        });

      return { conversationId, conversationMessage };
    } catch (err) {
      await rollback.execute();
      activeStreams.delete(conversationId);
      throw err;
    }
  },

  async executeBackgroundStream(params: ExecuteBackgroundStreamParams) {
    const {
      conversationId,
      userId,
      conversationMessage,
      aiProvider,
      history,
      systemPrompt,
      agentSystemPrompt,
      agentTemperature,
      agentMaxTokens,
      hasLargeAttachment,
      abortController,
      rollback,
      attachmentsToRemove,
      descendantIds,
      providerId,
      numModelId,
    } = params;

    let content = "";
    // Clear rollback stack now that the AI stream has officially started emitting chunks
    rollback.clear();

    // Safely delete removed attachments on edit now that stream is actively running
    if (attachmentsToRemove.length > 0) {
      await conversationService.removeAttachmentFilesSafely(attachmentsToRemove.map((a) => a.id));
    }
    if (descendantIds.length > 0) {
      await conversationService.inactivateMessagesAndRemoveFiles(descendantIds);
    }

    try {
      const responseStream = await aiProvider.stream({
        agentSystemPrompt,
        systemPrompt,
        tools: {
          webSearch: true,
          attachmentSearch: hasLargeAttachment,
        },
        messages: history,
        temperature: agentTemperature,
        maxTokens: agentMaxTokens,
        lastMessageId: conversationMessage.id,
        conversationId,
        signal: abortController.signal,
        onChunk: (chunk: string) => {
          if (chunk) {
            content += chunk;
            streamPubSubService.appendStreamChunk(conversationId, chunk);
          }
        },
      });

      if (responseStream && responseStream.content) {
        await conversationService.saveMessage({
          conversationId,
          userId,
          providerId,
          modelId: numModelId,
          role: "ASSISTANT",
          message: responseStream.content,
          parentId: responseStream.lastMessageId || conversationMessage.id,
          tokenUsage: responseStream.usage,
        });
      }

      // Check if stream was aborted by user without throwing
      if (abortController.signal.aborted) {
        if (!(responseStream && responseStream.content)) {
          await streamService.logAIError({
            conversationId,
            userId,
            providerId,
            modelId: numModelId,
            errorMessage: "Stream was aborted",
            parentId: responseStream?.lastMessageId || conversationMessage.id,
            status: "ACTIVE",
          });
        }
        logger.info("Stream was aborted by user");
        await streamPubSubService.finalizeStreamInRedis(conversationId, "stopped");
        return;
      }

      await streamPubSubService.finalizeStreamInRedis(conversationId, "done");
    } catch (streamError: any) {
      if (isAbortError(streamError, abortController.signal)) {
        logger.info("Stream interrupted by user abort");
        if (content && content.trim().length > 0) {
          try {
            const estimated = estimateTokenUsage({
              messages: history,
              content,
            });

            await conversationService.saveMessage({
              conversationId,
              userId,
              providerId,
              modelId: numModelId,
              role: "ASSISTANT",
              message: content,
              parentId: conversationMessage.id,
              tokenUsage: {
                promptTokens: estimated.promptTokens,
                completionTokens: estimated.completionTokens,
                totalTokens: estimated.totalTokens,
              },
            });
          } catch (saveErr) {
            logger.error("Failed to save partial message on abort", saveErr);
          }
        } else {
          await streamService.logAIError({
            conversationId,
            userId,
            providerId,
            modelId: numModelId,
            errorMessage: "Stream was aborted",
            parentId: conversationMessage.id,
            status: "ACTIVE",
          });
        }
        await streamPubSubService.finalizeStreamInRedis(conversationId, "stopped");
        return;
      }

      logger.error("AI streaming error", streamError);
      const errorPayload = formatStreamError(streamError);
      await streamPubSubService.finalizeStreamInRedis(conversationId, "error", errorPayload);
    } finally {
      activeStreams.delete(conversationId);
    }
  },
};
