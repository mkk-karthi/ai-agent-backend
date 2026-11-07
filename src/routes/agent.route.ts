import { Router } from "express";
import { asyncHandler } from "../utils/async-handler";
import { agentController } from "../controllers/agent.controller";
import { adminMiddleware } from "../middlewares/admin.middleware";
import { validate } from "../middlewares/validate.middleware";
import { agentUpload } from "../config/upload";
import {
  createAgentSchema,
  toggleAgentStatusSchema,
  updateAgentSchema,
} from "../modules/agent.schema";

const agentRouter = Router();

agentRouter.get("/", asyncHandler(agentController.getAgents));
agentRouter.get("/field-types", asyncHandler(agentController.getFieldTypes));
agentRouter.get("/:id", asyncHandler(agentController.getAgent));

agentRouter.post(
  "/",
  adminMiddleware,
  agentUpload.single("thumbnail"),
  validate(createAgentSchema),
  asyncHandler(agentController.createAgent),
);

agentRouter.put(
  "/:id",
  adminMiddleware,
  agentUpload.single("thumbnail"),
  validate(updateAgentSchema),
  asyncHandler(agentController.updateAgent),
);

agentRouter.patch(
  "/:id/status",
  adminMiddleware,
  validate(toggleAgentStatusSchema),
  asyncHandler(agentController.toggleStatus),
);

agentRouter.delete("/:id", adminMiddleware, asyncHandler(agentController.deleteAgent));

export default agentRouter;
