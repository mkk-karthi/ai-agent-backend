import type { Request, Response } from "express";
import { ApiError } from "../utils/api-error";
import { sendResponse } from "../utils/api-response";
import { parsePositiveIntParam, requireUser } from "../utils/request";
import { providerService } from "../services/provider.service";

export const providerController = {
  async getProviders(req: Request, res: Response) {
    const user = requireUser(req);
    const isAdmin = user.role === "ADMIN";
    const datas = await providerService.getProviders(isAdmin);

    if (!datas) throw new ApiError(404, "Providers not found.");
    sendResponse(res, 200, datas, "Providers fetched successfully");
  },

  async getProviderLimits(req: Request, res: Response) {
    const user = requireUser(req);
    const datas = await providerService.getProviderLimits(user.id);
    sendResponse(res, 200, datas, "Provider limits fetched successfully");
  },

  async updateModelStatus(req: Request, res: Response) {
    requireUser(req);
    const id = parsePositiveIntParam(req.params.id, "model ID");
    const datas = await providerService.updateModelStatus(id, req.body.status);
    sendResponse(res, 200, datas, "Model updated successfully");
  },

  async updateProvider(req: Request, res: Response) {
    requireUser(req);
    const id = parsePositiveIntParam(req.params.id, "provider ID");
    const datas = await providerService.updateProvider(id, req.body);
    sendResponse(res, 200, datas, "Provider updated successfully");
  },

  async syncModels(req: Request, res: Response) {
    requireUser(req);
    const id = parsePositiveIntParam(req.params.id, "provider ID");
    const datas = await providerService.syncModels(id);
    sendResponse(res, 200, datas, "Models synced successfully");
  },

  async getUsageTokens(req: Request, res: Response) {
    requireUser(req);
    const update = await providerService.getUsageTokens({
      type: (req.query.type as "day" | "week") || "day",
      limit: req.query.limit ? Number(req.query.limit) : 4,
      userId: req.query.userId ? String(req.query.userId) : undefined,
    });
    sendResponse(res, 200, update, "Token usage fetched successfully");
  },

  async getProviderUsage(req: Request, res: Response) {
    requireUser(req);
    const providerId = parsePositiveIntParam(req.query.providerId, "provider ID");
    const update = await providerService.getProviderUsage(providerId);
    sendResponse(res, 200, update, "Provider usage fetched successfully");
  },

  async getModelUsage(req: Request, res: Response) {
    requireUser(req);
    const parsedId = req.query.providerId ? Number(req.query.providerId) : undefined;
    const providerId = parsedId && Number.isInteger(parsedId) && parsedId > 0 ? parsedId : undefined;
    const data = await providerService.getModelUsage(providerId);
    sendResponse(res, 200, data, "Model usage fetched successfully");
  },

  async getDashboardStats(req: Request, res: Response) {
    requireUser(req);
    const stats = await providerService.getDashboardStats();
    sendResponse(res, 200, stats, "Dashboard stats fetched successfully");
  },
};
