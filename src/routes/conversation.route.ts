import { Router } from "express";
import { asyncHandler } from "../utils/async-handler";
import { validate } from "../middlewares/validate.middleware";
import {
  chatSchema,
  conversationShareSchema,
  createConversationSchema,
  messageFeedbackSchema,
  pinConversationSchema,
  retryChatSchema,
  stopStreamSchema,
  updateConversationSchema,
} from "../modules/conversation.schema";
import { conversationController } from "../controllers/conversation.controller";
import { paginationSchema } from "../modules/common.schema";
import { upload } from "../config/upload";
import { appConfig } from "../config/app.config";

const conversationRouter = Router();

conversationRouter.post(
  "/create",
  validate(createConversationSchema),
  asyncHandler(conversationController.createConversation),
);

conversationRouter.post(
  "/generate-stream",
  upload.array("files", appConfig.upload.maxFiles),
  validate(chatSchema),
  asyncHandler(conversationController.generateStream),
);
conversationRouter.post(
  "/retry-stream",
  validate(retryChatSchema),
  asyncHandler(conversationController.retryStream),
);
conversationRouter.post(
  "/stop-stream",
  validate(stopStreamSchema),
  asyncHandler(conversationController.stopStream),
);
conversationRouter.get("/active-streams", asyncHandler(conversationController.getActiveStreams));
conversationRouter.get("/stream/:id", asyncHandler(conversationController.subscribeToStream));
conversationRouter.get("/stream/:id/status", asyncHandler(conversationController.getStreamStatus));
conversationRouter.patch(
  "/message/:id/feedback",
  validate(messageFeedbackSchema),
  asyncHandler(conversationController.updateMessageFeedback),
);
conversationRouter.get("/attachment/:id", asyncHandler(conversationController.downloadAttachment));

conversationRouter.get(
  "/",
  validate(paginationSchema, "query"),
  asyncHandler(conversationController.conversations),
);

conversationRouter.get("/pin", asyncHandler(conversationController.pinnedConversations));
conversationRouter.put(
  "/pin/:id",
  validate(pinConversationSchema),
  asyncHandler(conversationController.pinConversation),
);
conversationRouter.get(
  "/share/options",
  asyncHandler(conversationController.conversationShareOptions),
);
conversationRouter.post(
  "/share",
  validate(conversationShareSchema),
  asyncHandler(conversationController.shareConversation),
);

conversationRouter.put(
  "/:id",
  validate(updateConversationSchema),
  asyncHandler(conversationController.updateConversation),
);
conversationRouter.delete("/:id", asyncHandler(conversationController.deleteConversation));
conversationRouter.get("/:id", asyncHandler(conversationController.conversation));
conversationRouter.get(
  "/messages/:id",
  validate(paginationSchema, "query"),
  asyncHandler(conversationController.conversationMessages),
);

export default conversationRouter;
