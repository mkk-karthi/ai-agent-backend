import { Router } from "express";
import { asyncHandler } from "../utils/async-handler";
import { providerController } from "../controllers/provider.controller";
import { adminMiddleware } from "../middlewares/admin.middleware";
import { validate } from "../middlewares/validate.middleware";
import {
  tokenUsageSchema,
  updateModelSchema,
  updateProviderSchema,
} from "../modules/provider.schema";

const providerRouter = Router();

providerRouter.get("/limits", asyncHandler(providerController.getProviderLimits));

// Analytics and Dashboard routes (Admin)
providerRouter.get(
  "/token-usage",
  adminMiddleware,
  validate(tokenUsageSchema, "query"),
  asyncHandler(providerController.getUsageTokens),
);
providerRouter.get(
  "/usage",
  adminMiddleware,
  validate(tokenUsageSchema, "query"),
  asyncHandler(providerController.getUsageTokens),
);
providerRouter.get(
  "/provider-usage",
  adminMiddleware,
  asyncHandler(providerController.getProviderUsage),
);
providerRouter.get(
  "/model-usage",
  adminMiddleware,
  asyncHandler(providerController.getModelUsage),
);
providerRouter.get(
  "/dashboard-stats",
  adminMiddleware,
  asyncHandler(providerController.getDashboardStats),
);

providerRouter.get("/", asyncHandler(providerController.getProviders));

providerRouter.patch(
  "/model/:id",
  adminMiddleware,
  validate(updateModelSchema),
  asyncHandler(providerController.updateModelStatus),
);
providerRouter.post(
  "/sync-model/:id",
  adminMiddleware,
  asyncHandler(providerController.syncModels),
);
providerRouter.put(
  "/:id",
  adminMiddleware,
  validate(updateProviderSchema),
  asyncHandler(providerController.updateProvider),
);

export default providerRouter;
