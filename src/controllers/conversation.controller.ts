import type { Request, Response } from "express";
import { ApiError } from "../utils/api-error";
import { prisma } from "../config/prisma";
import { conversationService } from "../services/conversation.service";
import { streamService, streamPubSubService } from "../services/stream.service";
import { sendResponse } from "../utils/api-response";
import { requireUser } from "../utils/request";
import logger from "../utils/logger";

export const conversationController = {
  async createConversation(req: Request, res: Response) {
    const user = requireUser(req);

    // Connect client connection close and aborted requests to AbortController signal
    const abortController = new AbortController();
    const onAbort = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    req.on("close", onAbort);
    req.on("aborted", onAbort);
    res.on("close", onAbort);

    try {
      const data = await conversationService.createConversation(
        req.body,
        user.id,
        abortController.signal,
      );
      sendResponse(res, 201, data, "Conversation created");
    } finally {
      req.off("close", onAbort);
      req.off("aborted", onAbort);
      res.off("close", onAbort);
    }
  },

  async handleStreamRequest(
    req: Request,
    res: Response,
    type: "new" | "edit" | "retry",
    files?: Express.Multer.File[],
  ) {
    const user = requireUser(req);
    const timezone =
      (req.headers["x-timezone"] as string) || (req.body?.timezone as string) || undefined;

    const locale = (req.headers["x-locale"] as string) || (req.body?.locale as string) || undefined;

    const countryCode =
      (req.headers["cf-ipcountry"] as string) ||
      (req.headers["x-country"] as string) ||
      (req.headers["x-vercel-ip-country"] as string) ||
      undefined;

    const city = (req.headers["x-vercel-ip-city"] as string) || undefined;
    const conversationId = req.body.conversationId ?? "";
    if (!conversationId) throw new ApiError(400, "Conversation ID is required");

    // Track request abort/close before response completes
    const onStreamReqAbort = () => {
      if (!res.writableEnded) {
        logger.info(
          `[handleStreamRequest] Client closed HTTP connection early for ${conversationId}`,
        );
        void streamService.stopStream(conversationId, user.id);
      }
    };
    req.on("close", onStreamReqAbort);
    req.on("aborted", onStreamReqAbort);
    res.on("close", onStreamReqAbort);

    try {
      // Prepare stream synchronously: parses files, validates model/token limits, and saves USER message in DB
      const { conversationMessage } = await streamService.prepareStreamChat({
        type,
        id: req.body.id ?? "",
        prompt: req.body.prompt ?? "",
        modelId: req.body.modelId ?? "",
        conversationId,
        userId: user.id,
        attachmentIds: req.body.attachmentIds ?? [],
        files,
        timezone,
        locale,
        geoHint: {
          countryCode,
          city,
        },
      });

      // Return JSON response AFTER user message and attachments have been successfully parsed and saved in DB
      sendResponse(
        res,
        200,
        {
          conversationId,
          isStreaming: true,
          messageId: conversationMessage?.id,
        },
        "Stream generation started",
      );
    } finally {
      req.off("close", onStreamReqAbort);
      req.off("aborted", onStreamReqAbort);
      res.off("close", onStreamReqAbort);
    }
  },

  async generateStream(req: Request, res: Response) {
    const files = req.files
      ? Array.isArray(req.files)
        ? req.files
        : Object.values(req.files).flat()
      : req.file
        ? [req.file]
        : undefined;

    await conversationController.handleStreamRequest(
      req,
      res,
      req.body.id ? "edit" : "new",
      files as Express.Multer.File[] | undefined,
    );
  },

  async retryStream(req: Request, res: Response) {
    await conversationController.handleStreamRequest(req, res, "retry");
  },

  async stopStream(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    const conversationId = req.body.conversationId;
    if (!conversationId) throw new ApiError(400, "Conversation ID is required");

    await streamService.stopStream(conversationId, req.user.id);
    sendResponse(res, 200, { stopped: true }, "Stream stopped successfully");
  },

  async subscribeToStream(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    const conversationId = String(req.params.id);
    if (!conversationId) throw new ApiError(400, "Conversation ID is required");

    // Verify conversation access
    await conversationService.getConversation(conversationId, req.user.id);

    // Set SSE headers
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    if (typeof res.flushHeaders === "function") {
      res.flushHeaders();
    }

    let isCleanedUp = false;
    let heartbeatTimer: NodeJS.Timeout | null = null;
    let redisSub: any = null;

    const cleanup = () => {
      if (isCleanedUp) return;
      isCleanedUp = true;
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      if (redisSub) {
        try {
          redisSub.unsubscribe().catch(() => {});
          redisSub.quit().catch(() => {});
        } catch {}
      }
      if (!res.destroyed && !res.writableEnded) {
        try {
          res.end();
        } catch {}
      }
    };

    req.on("close", cleanup);
    res.on("error", cleanup);
    res.on("close", cleanup);

    const sendSSE = (data: { type: string; text?: string }) => {
      if (!isCleanedUp && !res.destroyed && !res.writableEnded) {
        try {
          res.write(`data: ${JSON.stringify(data)}\n\n`);
        } catch {
          cleanup();
        }
      }
    };

    // Heartbeat every 15s to keep connection alive through proxies
    heartbeatTimer = setInterval(() => {
      sendSSE({ type: "ping" });
    }, 15000);

    // Subscribe to live Redis pub/sub channel FIRST so no live tokens are dropped
    const { sub, channel } = streamPubSubService.createStreamSubscriber(conversationId);
    redisSub = sub;

    try {
      await redisSub.subscribe(channel);
      redisSub.on("message", (ch: string, message: string) => {
        if (ch === channel) {
          try {
            const parsed = JSON.parse(message);
            sendSSE(parsed);
            if (parsed.type === "end" || parsed.type === "stopped" || parsed.type === "error") {
              cleanup();
            }
          } catch (err) {
            logger.warn(`[SSE Stream] Failed to parse message for ${conversationId}:`, err);
          }
        }
      });
    } catch (err) {
      logger.warn(`[SSE Stream] Redis subscriber failed for ${conversationId}:`, err);
      cleanup();
      return;
    }

    const { accumulatedText, status } = await streamPubSubService.getStreamState(conversationId);

    // Replay what was already streamed
    if (accumulatedText) {
      sendSSE({ type: "replay", text: accumulatedText });
    }

    // Check if stream is already finished
    if (status === "done" || status === "end") {
      sendSSE({ type: "end", text: "" });
      cleanup();
      return;
    }

    if (status === "stopped") {
      sendSSE({ type: "stopped", text: "" });
      cleanup();
      return;
    }

    if (status === "error") {
      sendSSE({ type: "error", text: "" });
      cleanup();
      return;
    }
  },

  async getStreamStatus(req: Request, res: Response) {
    const user = requireUser(req);
    const conversationId = String(req.params.id);
    if (!conversationId) throw new ApiError(400, "Conversation ID is required");

    await conversationService.getConversation(conversationId, user.id);
    const status = await streamPubSubService.getStreamStatus(conversationId);
    sendResponse(res, 200, { status: status || "idle", isStreaming: status === "streaming" });
  },

  async getActiveStreams(req: Request, res: Response) {
    const user = requireUser(req);
    const activeIds = streamService.getActiveStreamIds();
    if (activeIds.length === 0) {
      return sendResponse(res, 200, { activeConversationIds: [] });
    }

    // Verify conversations is active
    const userConversations = await prisma.conversation.findMany({
      where: {
        id: { in: activeIds },
        userId: user.id,
        status: "ACTIVE",
      },
      select: { id: true },
    });

    sendResponse(res, 200, {
      activeConversationIds: userConversations.map((c) => c.id),
    });
  },

  async updateMessageFeedback(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    const id = String(req.params.id);
    if (!id) throw new ApiError(400, "Message ID is required");

    const data = await conversationService.updateMessageFeedback(
      id,
      req.user.id,
      req.body.feedback ?? null,
    );
    sendResponse(res, 200, data, "Feedback updated successfully");
  },

  async conversations(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");

    const data = await conversationService.conversationList(req.body, req.user.id);
    sendResponse(res, 200, data, "Conversations fetched");
  },

  async pinnedConversations(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");

    const data = await conversationService.pinnedConversationList(req.user.id);
    sendResponse(res, 200, data, "Conversations fetched");
  },

  async conversation(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    const id = String(req.params.id);
    if (!id) throw new ApiError(400, "Conversation ID is required");

    const data = await conversationService.getConversation(id, req.user?.id);
    sendResponse(res, 200, data, "Conversation fetched");
  },

  async conversationMessages(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    const id = String(req.params.id);
    if (!id) throw new ApiError(400, "Conversation message ID is required");

    const data = await conversationService.conversationMessages(id, req.body, req.user.id);
    sendResponse(res, 200, data, "Conversation messages fetched");
  },

  async updateConversation(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    const id = String(req.params.id);
    if (!id) throw new ApiError(400, "Conversation ID is required");

    const data = await conversationService.updateConversation(id, req.body.name, req.user?.id);
    sendResponse(res, 200, data, "Conversation updated");
  },

  async deleteConversation(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    const id = String(req.params.id);
    if (!id) throw new ApiError(400, "Conversation ID is required");

    await conversationService.deleteConversation(id, req.user.id);
    sendResponse(res, 200, null, "Conversation deleted");
  },

  async pinConversation(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    const id = String(req.params.id);
    if (!id) throw new ApiError(400, "Conversation ID is required");

    await conversationService.pinConversation(id, req.user.id, req.body.isPinned ?? false);
    sendResponse(res, 200, null, "Conversation pinned");
  },

  async conversationShareOptions(req: Request, res: Response) {
    const data = await conversationService.conversationShareOptions();
    sendResponse(res, 200, data, "Fetched succesfully");
  },

  async shareConversation(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");

    const data = await conversationService.shareConversation(req.body, req.user.id);
    sendResponse(res, 200, data, "Conversation shared");
  },

  async getShareConversation(req: Request, res: Response) {
    const id = String(req.params.id);
    if (!id) throw new ApiError(400, "Conversation ID is required");

    const data = await conversationService.getShareConversation({
      id,
      userId: req.user?.id,
    });
    sendResponse(res, 200, data, "Conversation fetched");
  },

  async sharedConversationMessages(req: Request, res: Response) {
    const id = String(req.params.id);
    if (!id) throw new ApiError(400, "Conversation ID is required");

    await conversationService.getShareConversation({
      conversationId: id,
      userId: req.user?.id,
    });

    const data = await conversationService.conversationMessages(id, req.body, req.user?.id);
    sendResponse(res, 200, data, "Conversation messages fetched");
  },

  async downloadAttachment(req: Request, res: Response) {
    const id = String(req.params.id);
    if (!id) throw new ApiError(400, "ID is required");

    const attachment = await conversationService.getAttachment(id, req.user?.id);

    const isDownload = req.query.download === "true" || req.query.download === "1";
    const dispositionType = isDownload ? "attachment" : "inline";

    res.setHeader("Content-Type", attachment.mimeType);
    res.setHeader(
      "Content-Disposition",
      `${dispositionType}; filename="${encodeURIComponent(attachment.originalName)}"`,
    );
    res.setHeader("X-Content-Type-Options", "nosniff");

    return res.sendFile(attachment.path);
  },
};
