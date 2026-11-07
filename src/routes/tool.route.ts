import { Router } from "express";
import { asyncHandler } from "../utils/async-handler";
import { toolController } from "../controllers/tool.controller";
import { adminMiddleware } from "../middlewares/admin.middleware";
import { validate } from "../middlewares/validate.middleware";
import { createToolSchema, toggleToolStatusSchema, updateToolSchema } from "../modules/tool.schema";

const toolRouter = Router();

toolRouter.get("/", asyncHandler(toolController.getTools));
toolRouter.get("/:id", asyncHandler(toolController.getTool));

toolRouter.post(
  "/",
  adminMiddleware,
  validate(createToolSchema),
  asyncHandler(toolController.createTool),
);

toolRouter.put(
  "/:id",
  adminMiddleware,
  validate(updateToolSchema),
  asyncHandler(toolController.updateTool),
);

toolRouter.patch(
  "/:id/status",
  adminMiddleware,
  validate(toggleToolStatusSchema),
  asyncHandler(toolController.toggleStatus),
);

toolRouter.delete("/:id", adminMiddleware, asyncHandler(toolController.deleteTool));

export default toolRouter;
