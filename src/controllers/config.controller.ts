import { Request, Response } from "express";
import { publicConfig } from "../config/app.config";
import { sendResponse } from "../utils/api-response";

export const configController = {
  getConfig: async (_req: Request, res: Response) => {
    return sendResponse(res, 200, publicConfig, "Configuration retrieved successfully");
  },
};

