import type { Request, Response } from "express";
import { ApiError } from "../utils/api-error";
import { sendResponse } from "../utils/api-response";
import { agentService } from "../services/agent.service";
import type { Status } from "@prisma/client";

export const agentController = {
  async getAgents(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");

    const isAdmin = req.user.role === "ADMIN";
    const toolId = req.query.toolId ? Number(req.query.toolId) : undefined;
    const search = req.query.search as string | undefined;
    const status = req.query.status as Status | undefined;

    const agents = await agentService.getAgents({
      toolId: toolId && !isNaN(toolId) ? toolId : undefined,
      search,
      status,
      isAdmin,
    });

    sendResponse(res, 200, agents, "Agents fetched successfully");
  },

  async getAgent(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    const id = Number(req.params.id);
    if (!id || isNaN(id)) throw new ApiError(400, "Valid agent ID is required");

    const isAdmin = req.user.role === "ADMIN";
    const agent = await agentService.getAgentById(id, isAdmin);
    sendResponse(res, 200, agent, "Agent fetched successfully");
  },

  async createAgent(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");

    const agent = await agentService.createAgent(req.body, req.file);
    sendResponse(res, 201, agent, "Agent created successfully");
  },

  async updateAgent(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    const id = Number(req.params.id);
    if (!id || isNaN(id)) throw new ApiError(400, "Valid agent ID is required");

    const agent = await agentService.updateAgent(id, req.body, req.file);
    sendResponse(res, 200, agent, "Agent updated successfully");
  },

  async toggleStatus(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    const id = Number(req.params.id);
    if (!id || isNaN(id)) throw new ApiError(400, "Valid agent ID is required");

    const agent = await agentService.toggleAgentStatus(id, req.body.status);
    sendResponse(res, 200, agent, "Agent status updated successfully");
  },

  async deleteAgent(req: Request, res: Response) {
    if (!req.user) throw new ApiError(401, "Unauthorized");
    const id = Number(req.params.id);
    if (!id || isNaN(id)) throw new ApiError(400, "Valid agent ID is required");

    await agentService.deleteAgent(id);
    sendResponse(res, 200, null, "Agent deleted successfully");
  },

  async getFieldTypes(_req: Request, res: Response) {
    const fieldTypes = agentService.getFieldTypes();
    sendResponse(res, 200, fieldTypes, "Field types fetched successfully");
  },
};
