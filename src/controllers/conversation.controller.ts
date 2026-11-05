import type { Request, Response } from "express";
import { ApiError } from "../utils/api-error";
import { conversationService } from "../services/conversation.service";
import { sendResponse } from "../utils/api-response";

export const conversationController = {
  async createConversation(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");

    const data = await conversationService.createConversation(req.body, req.user.id);
    sendResponse(res, 201, data, "Conversation created");
  },

  async streamContent(
    req: Request,
    res: Response,
    type: "generate" | "edit" | "retry",
    files?: Express.Multer.File[],
  ) {
    if (!req.user) throw new ApiError(401, "Unauthorized");

    const timezone =
      (req.headers["x-timezone"] as string) || (req.body?.timezone as string) || undefined;

    const locale = (req.headers["x-locale"] as string) || (req.body?.locale as string) || undefined;

    const countryCode =
      (req.headers["cf-ipcountry"] as string) ||
      (req.headers["x-country"] as string) ||
      (req.headers["x-vercel-ip-country"] as string) ||
      undefined;

    const city = (req.headers["x-vercel-ip-city"] as string) || undefined;

    await conversationService.streamChat({
      type,
      id: req.body.id ?? "",
      prompt: req.body.prompt ?? "",
      modelId: req.body.modelId ?? "",
      conversationId: req.body.conversationId ?? "",
      userId: req.user.id,
      attachmentIds: req.body.attachmentIds ?? [],
      files,
      timezone,
      locale,
      geoHint: {
        countryCode,
        city,
      },
      onStart: () => {
        res.setHeader("Content-Type", "text/event-stream");
        res.setHeader("Transfer-Encoding", "chunked");
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Connection", "keep-alive");
        res.write(JSON.stringify({ type: "start", text: "" }));
      },
      onChunk: (type: string, text: string) => {
        res.write(JSON.stringify({ type, text }));
      },
      onEnd: () => {
        res.write(JSON.stringify({ type: "end", text: "" }));
        res.end();
      },
    });
  },

  async generateStreamContent(req: Request, res: Response) {
    const files = req.files
      ? Array.isArray(req.files)
        ? req.files
        : Object.values(req.files).flat()
      : req.file
        ? [req.file]
        : undefined;

    await conversationController.streamContent(
      req,
      res,
      req.body.id ? "edit" : "generate",
      files as Express.Multer.File[] | undefined,
    );
  },

  async retryStreamContent(req: Request, res: Response) {
    await conversationController.streamContent(req, res, "retry");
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
    if (!req.params.id) throw new ApiError(400, "Id is required");

    const data = await conversationService.getConversation(req.params.id as string, req.user?.id);
    sendResponse(res, 200, data, "Conversation fetched");
  },

  async conversationMessages(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    if (!req.params.id) throw new ApiError(400, "Id is required");

    const data = await conversationService.conversationMessages(
      req.params.id as string,
      req.body,
      req.user.id,
    );
    sendResponse(res, 200, data, "Conversation messages fetched");
  },

  async updateConversation(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    if (!req.params.id) throw new ApiError(400, "Id is required");
    if (!req.body) throw new ApiError(400, "Body is required");
    if (!req.body.name) throw new ApiError(400, "Name is required");

    const data = await conversationService.updateConversation(
      req.params.id as string,
      req.body.name,
      req.user?.id,
    );
    sendResponse(res, 200, data, "Conversation updated");
  },

  async deleteConversation(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    if (!req.params.id) throw new ApiError(400, "Id is required");

    const data = await conversationService.deleteConversation(req.params.id as string, req.user.id);
    sendResponse(res, 200, null, "Conversation deleted");
  },

  async pinConversation(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    if (!req.params.id) throw new ApiError(400, "Id is required");
    if (!req.body) throw new ApiError(400, "Body is required");
    if (req.body.isPinned === undefined) throw new ApiError(400, "Is pinned is required");

    const data = await conversationService.pinConversation(
      req.params.id as string,
      req.user.id,
      req.body.isPinned ?? false,
    );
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
    if (!req.params.id) throw new ApiError(400, "Id is required");

    const data = await conversationService.getShareConversation({
      id: req.params.id as string,
      userId: req.user?.id,
    });
    sendResponse(res, 200, data, "Conversation fetched");
  },

  async sharedConversationMessages(req: Request, res: Response) {
    if (!req.params.id) throw new ApiError(400, "Id is required");
    await conversationService.getShareConversation({
      conversationId: req.params.id as string,
      userId: req.user?.id,
    });

    const data = await conversationService.conversationMessages(
      req.params.id as string,
      req.body,
      req.user?.id,
    );
    sendResponse(res, 200, data, "Conversation messages fetched");
  },

  async downloadAttachment(req: Request, res: Response) {
    if (!req.params.id) throw new ApiError(400, "Id is required");

    const attachment = await conversationService.getAttachment(
      req.params.id as string,
      req.user?.id,
    );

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
