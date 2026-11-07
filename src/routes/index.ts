import { Router } from "express";
import authRouter from "./auth.route";
import { authenticate } from "../middlewares/auth.middleware";
import userRouter from "./user.route";
import conversationRouter from "./conversation.route";
import tokenRouter from "./token.route";
import providerRouter from "./provider.route";
import toolRouter from "./tool.route";
import agentRouter from "./agent.route";
import configRouter from "./config.route";
import { asyncHandler } from "../utils/async-handler";
import { conversationController } from "../controllers/conversation.controller";
import { validate } from "../middlewares/validate.middleware";
import { paginationSchema } from "../modules/common.schema";

const router = Router();

router.get("/test", async (req, res) => {
  res.json({
    success: true,
  });
});

router.use("/auth", authRouter);
router.use("/user", authenticate, userRouter);
router.use("/conversation", authenticate, conversationRouter);
router.use("/token", authenticate, tokenRouter);
router.use("/provider", authenticate, providerRouter);
router.use("/tool", authenticate, toolRouter);
router.use("/agent", authenticate, agentRouter);
router.use("/config", configRouter);

router.get(
  "/shared/conversation/:id",
  authenticate,
  asyncHandler(conversationController.getShareConversation),
);
router.get(
  "/shared/conversation/messages/:id",
  authenticate,
  validate(paginationSchema, "query"),
  asyncHandler(conversationController.sharedConversationMessages),
);
router.get(
  "/shared/attachment/:id",
  authenticate,
  asyncHandler(conversationController.downloadAttachment),
);


export default router;
