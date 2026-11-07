import type { Request, Response } from "express";
import { ApiError } from "../utils/api-error";
import { sendResponse } from "../utils/api-response";
import { toolService } from "../services/tool.service";

export const toolController = {
  async getTools(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");

    const isAdmin = req.user.role === "ADMIN";
    const tools = await toolService.getTools(isAdmin);
    sendResponse(res, 200, tools, "Tools fetched successfully");
  },

  async getTool(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    const id = Number(req.params.id);
    if (!id || isNaN(id)) throw new ApiError(400, "Valid tool ID is required");

    const isAdmin = req.user.role === "ADMIN";
    const tool = await toolService.getToolById(id, isAdmin);
    sendResponse(res, 200, tool, "Tool fetched successfully");
  },

  async createTool(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");

    const tool = await toolService.createTool(req.body);
    sendResponse(res, 201, tool, "Tool created successfully");
  },

  async updateTool(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    const id = Number(req.params.id);
    if (!id || isNaN(id)) throw new ApiError(400, "Valid tool ID is required");

    const tool = await toolService.updateTool(id, req.body);
    sendResponse(res, 200, tool, "Tool updated successfully");
  },

  async toggleStatus(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    const id = Number(req.params.id);
    if (!id || isNaN(id)) throw new ApiError(400, "Valid tool ID is required");

    const tool = await toolService.toggleToolStatus(id, req.body.status);
    sendResponse(res, 200, tool, "Tool status updated successfully");
  },

  async deleteTool(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    const id = Number(req.params.id);
    if (!id || isNaN(id)) throw new ApiError(400, "Valid tool ID is required");

    await toolService.deleteTool(id);
    sendResponse(res, 200, null, "Tool deleted successfully");
  },
};
