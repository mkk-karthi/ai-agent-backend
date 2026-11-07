import { Router } from "express";
import { configController } from "../controllers/config.controller";
import { asyncHandler } from "../utils/async-handler";

const router = Router();

router.get("/", asyncHandler(configController.getConfig));

export default router;

