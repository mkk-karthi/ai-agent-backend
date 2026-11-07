import { Status } from "@prisma/client";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/api-error";
import type { CreateToolInput, UpdateToolInput } from "../modules/tool.schema";

export const toolService = {
  async getTools(isAdmin = false) {
    const tools = await prisma.tool.findMany({
      where: {
        deletedAt: null,
        ...(isAdmin ? {} : { status: Status.ACTIVE }),
      },
      select: {
        id: true,
        name: true,
        status: true,
        agents: {
          where: {
            deletedAt: null,
            ...(isAdmin ? {} : { status: Status.ACTIVE }),
          },
          select: {
            id: true,
            name: true,
            thumbnailImage: true,
            description: true,
            toolId: true,
            status: true,
          },
          orderBy: { id: "asc" },
        },
      },
      orderBy: {
        id: "asc",
      },
    });

    return tools;
  },

  async getToolById(id: number, isAdmin = false) {
    const tool = await prisma.tool.findFirst({
      where: {
        id,
        deletedAt: null,
        ...(isAdmin ? {} : { status: Status.ACTIVE }),
      },
      include: {
        agents: {
          where: {
            deletedAt: null,
            ...(isAdmin ? {} : { status: Status.ACTIVE }),
          },
          include: {
            inputFields: {
              orderBy: {
                sortOrder: "asc",
              },
            },
          },
        },
      },
    });

    if (!tool) {
      throw new ApiError(404, "Tool not found");
    }

    return tool;
  },

  async createTool(input: CreateToolInput) {
    const existing = await prisma.tool.findFirst({
      where: {
        name: {
          equals: input.name,
          mode: "insensitive",
        },
        deletedAt: null,
      },
    });

    if (existing) {
      throw new ApiError(400, "Tool with this name already exists");
    }

    return await prisma.tool.create({
      data: {
        name: input.name,
        status: input.status,
      },
    });
  },

  async updateTool(id: number, input: UpdateToolInput) {
    const tool = await prisma.tool.findFirst({
      where: { id, deletedAt: null },
    });

    if (!tool) {
      throw new ApiError(404, "Tool not found");
    }

    if (input.name && input.name.toLowerCase() !== tool.name.toLowerCase()) {
      const duplicate = await prisma.tool.findFirst({
        where: {
          name: {
            equals: input.name,
            mode: "insensitive",
          },
          deletedAt: null,
          id: { not: id },
        },
      });

      if (duplicate) {
        throw new ApiError(400, "Tool with this name already exists");
      }
    }

    return await prisma.tool.update({
      where: { id },
      data: {
        ...(input.name ? { name: input.name } : {}),
        ...(input.status ? { status: input.status } : {}),
      },
    });
  },

  async toggleToolStatus(id: number, status: Status) {
    const tool = await prisma.tool.findFirst({
      where: { id, deletedAt: null },
    });

    if (!tool) {
      throw new ApiError(404, "Tool not found");
    }

    return await prisma.tool.update({
      where: { id },
      data: { status },
    });
  },

  async deleteTool(id: number) {
    const tool = await prisma.tool.findFirst({
      where: { id, deletedAt: null },
    });

    if (!tool) {
      throw new ApiError(404, "Tool not found");
    }

    // Soft delete tool and cascade soft delete to its agents
    return await prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.agent.updateMany({
        where: { toolId: id, deletedAt: null },
        data: {
          deletedAt: now,
          status: Status.INACTIVE,
        },
      });

      return await tx.tool.update({
        where: { id },
        data: {
          deletedAt: now,
          status: Status.INACTIVE,
        },
      });
    });
  },
};

