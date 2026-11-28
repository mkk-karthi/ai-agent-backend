import fs from "fs";
import path from "path";
import { Prisma, Status } from "@prisma/client";
import { prisma } from "../config/prisma";
import { ApiError } from "../utils/api-error";
import { appConfig } from "../config/app.config";
import type { CreateAgentInput, UpdateAgentInput } from "../modules/agent.schema";
import logger from "../utils/logger";

export const agentService = {
  async getAgents({
    toolId,
    search,
    status,
    isAdmin = false,
  }: {
    toolId?: number;
    search?: string;
    status?: Status;
    isAdmin?: boolean;
  }) {
    const where: Prisma.AgentWhereInput = {
      deletedAt: null,
      ...(toolId ? { toolId } : {}),
      ...(search
        ? {
            name: {
              contains: search.trim(),
              mode: "insensitive",
            },
          }
        : {}),
      ...(isAdmin
        ? status
          ? { status }
          : {}
        : {
            status: Status.ACTIVE,
            tool: {
              status: Status.ACTIVE,
              deletedAt: null,
            },
          }),
    };

    const agents = await prisma.agent.findMany({
      where,
      select: {
        id: true,
        name: true,
        thumbnailImage: true,
        description: true,
        toolId: true,
        status: true,
        // System prompt and AI settings are ONLY exposed to admin!
        ...(isAdmin ? { systemPrompt: true, temperature: true, maxTokens: true } : {}),
        tool: {
          select: {
            id: true,
            name: true,
            status: true,
          },
        },
        inputFields: {
          select: {
            id: true,
            key: true,
            label: true,
            type: true,
            isRequired: true,
            maxFile: true,
            selectOptions: true,
            sortOrder: true,
          },
          orderBy: {
            sortOrder: "asc",
          },
        },
      },
      orderBy: {
        id: "asc",
      },
    });

    return agents;
  },

  async getAgentById(id: number, isAdmin = false) {
    const agent = await prisma.agent.findFirst({
      where: {
        id,
        deletedAt: null,
        ...(isAdmin
          ? {}
          : {
              status: Status.ACTIVE,
              tool: {
                status: Status.ACTIVE,
                deletedAt: null,
              },
            }),
      },
      select: {
        id: true,
        name: true,
        thumbnailImage: true,
        description: true,
        toolId: true,
        status: true,
        // System prompt and AI settings are ONLY exposed to admin!
        ...(isAdmin ? { systemPrompt: true, temperature: true, maxTokens: true } : {}),
        tool: {
          select: {
            id: true,
            name: true,
            status: true,
          },
        },
        inputFields: {
          select: {
            id: true,
            key: true,
            label: true,
            type: true,
            isRequired: true,
            maxFile: true,
            selectOptions: true,
            sortOrder: true,
          },
          orderBy: {
            sortOrder: "asc",
          },
        },
      },
    });

    if (!agent) {
      throw new ApiError(404, "Agent not found");
    }

    return agent;
  },

  async createAgent(input: CreateAgentInput, thumbnailFile?: Express.Multer.File) {
    try {
      const tool = await prisma.tool.findFirst({
        where: { id: input.toolId, deletedAt: null },
      });

      if (!tool) {
        throw new ApiError(400, "Referenced tool does not exist");
      }

      let thumbnailPath = input.thumbnailImage || null;
      if (thumbnailFile) {
        thumbnailPath = `/uploads/agent/${thumbnailFile.filename}`;
      }

      return await prisma.$transaction(async (tx) => {
        const agent = await tx.agent.create({
          data: {
            name: input.name,
            thumbnailImage: thumbnailPath,
            description: input.description,
            systemPrompt: input.systemPrompt,
            temperature: input.temperature ?? 0.7,
            maxTokens: input.maxTokens ?? appConfig.ai.defaultMaxTokens,
            toolId: input.toolId,
            status: input.status,
            inputFields: {
              create: input.inputFields.map((field, idx) => ({
                key: field.key,
                label: field.label,
                type: field.type,
                isRequired: field.isRequired,
                maxFile: field.maxFile ?? 1,
                selectOptions:
                  field.type === "SELECT" && field.selectOptions
                    ? (field.selectOptions as Prisma.InputJsonValue)
                    : Prisma.JsonNull,
                sortOrder: field.sortOrder ?? idx,
              })),
            },
          },
          include: {
            inputFields: {
              orderBy: {
                sortOrder: "asc",
              },
            },
            tool: true,
          },
        });

        return agent;
      });
    } catch (error) {
      if (thumbnailFile?.path && fs.existsSync(thumbnailFile.path)) {
        try {
          fs.unlinkSync(thumbnailFile.path);
        } catch (e) {
          logger.warn("Failed to clean up newly uploaded thumbnail on create error:", e);
        }
      }
      throw error;
    }
  },

  async updateAgent(id: number, input: UpdateAgentInput, thumbnailFile?: Express.Multer.File) {
    const existing = await prisma.agent.findFirst({
      where: { id, deletedAt: null },
      include: { inputFields: true },
    });

    if (!existing) {
      if (thumbnailFile?.path && fs.existsSync(thumbnailFile.path)) {
        try {
          fs.unlinkSync(thumbnailFile.path);
        } catch (e) {
          logger.warn("Failed to clean up thumbnail for non-existent agent:", e);
        }
      }
      throw new ApiError(404, "Agent not found");
    }

    if (input.toolId && input.toolId !== existing.toolId) {
      const tool = await prisma.tool.findFirst({
        where: { id: input.toolId, deletedAt: null },
      });
      if (!tool) {
        if (thumbnailFile?.path && fs.existsSync(thumbnailFile.path)) {
          try {
            fs.unlinkSync(thumbnailFile.path);
          } catch (e) {
            logger.warn("Failed to clean up thumbnail for invalid toolId update:", e);
          }
        }
        throw new ApiError(400, "Referenced tool does not exist");
      }
    }

    let thumbnailPath = existing.thumbnailImage;
    let oldFileToDelete: string | null = null;

    if (thumbnailFile) {
      if (thumbnailPath && thumbnailPath.startsWith("/uploads/agent/")) {
        const oldFilename = thumbnailPath.replace("/uploads/agent/", "");
        oldFileToDelete = path.join(process.cwd(), "uploads", "admin", "agent", oldFilename);
      }
      thumbnailPath = `/uploads/agent/${thumbnailFile.filename}`;
    } else if (
      input.removeThumbnail === true ||
      input.removeThumbnail === "true" ||
      input.thumbnailImage === "" ||
      input.thumbnailImage === null
    ) {
      if (thumbnailPath && thumbnailPath.startsWith("/uploads/agent/")) {
        const oldFilename = thumbnailPath.replace("/uploads/agent/", "");
        oldFileToDelete = path.join(process.cwd(), "uploads", "admin", "agent", oldFilename);
      }
      thumbnailPath = null;
    } else if (input.thumbnailImage !== undefined) {
      thumbnailPath = input.thumbnailImage;
    }

    try {
      const updated = await prisma.$transaction(async (tx) => {
        // If inputFields is provided, synchronize them (update existing, create new, delete removed)
        if (input.inputFields !== undefined) {
          const existingFields = existing.inputFields || [];
          const existingIds = new Set(existingFields.map((f) => f.id));
          const incomingIds = new Set(
            input.inputFields
              .map((f) => f.id)
              .filter((id): id is number => typeof id === "number" && !isNaN(id)),
          );

          // Delete fields that were removed
          const toDeleteIds = existingFields.filter((f) => !incomingIds.has(f.id)).map((f) => f.id);

          if (toDeleteIds.length > 0) {
            await tx.agentField.deleteMany({
              where: {
                id: { in: toDeleteIds },
                agentId: id,
              },
            });
          }

          // Update existing fields or create new fields
          for (let idx = 0; idx < input.inputFields.length; idx++) {
            const field = input.inputFields[idx];
            if (!field) continue;

            const fieldData = {
              key: field.key,
              label: field.label,
              type: field.type,
              isRequired: field.isRequired,
              maxFile: field.maxFile ?? 1,
              selectOptions:
                field.type === "SELECT" && field.selectOptions
                  ? (field.selectOptions as Prisma.InputJsonValue)
                  : Prisma.JsonNull,
              sortOrder: field.sortOrder ?? idx,
            };

            if (field.id && existingIds.has(field.id)) {
              await tx.agentField.update({
                where: { id: field.id },
                data: fieldData,
              });
            } else {
              await tx.agentField.create({
                data: {
                  agentId: id,
                  ...fieldData,
                },
              });
            }
          }
        }

        const agent = await tx.agent.update({
          where: { id },
          data: {
            ...(input.name ? { name: input.name } : {}),
            ...(input.toolId ? { toolId: input.toolId } : {}),
            thumbnailImage: thumbnailPath,
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.systemPrompt ? { systemPrompt: input.systemPrompt } : {}),
            ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
            ...(input.maxTokens !== undefined ? { maxTokens: input.maxTokens } : {}),
            ...(input.status ? { status: input.status } : {}),
          },
          include: {
            inputFields: {
              orderBy: {
                sortOrder: "asc",
              },
            },
            tool: true,
          },
        });

        return agent;
      });

      // Transaction succeeded: safe to clean up old thumbnail now
      if (oldFileToDelete && fs.existsSync(oldFileToDelete)) {
        try {
          fs.unlinkSync(oldFileToDelete);
        } catch (e) {
          logger.warn("Failed to remove old agent thumbnail:", e);
        }
      }

      return updated;
    } catch (error) {
      if (thumbnailFile?.path && fs.existsSync(thumbnailFile.path)) {
        try {
          fs.unlinkSync(thumbnailFile.path);
        } catch (e) {
          logger.warn("Failed to clean up newly uploaded thumbnail on update error:", e);
        }
      }
      throw error;
    }
  },

  async toggleAgentStatus(id: number, status: Status) {
    const agent = await prisma.agent.findFirst({
      where: { id, deletedAt: null },
    });

    if (!agent) {
      throw new ApiError(404, "Agent not found");
    }

    return await prisma.agent.update({
      where: { id },
      data: { status },
    });
  },

  async deleteAgent(id: number) {
    const agent = await prisma.agent.findFirst({
      where: { id, deletedAt: null },
    });

    if (!agent) {
      throw new ApiError(404, "Agent not found");
    }

    return await prisma.agent.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        status: Status.INACTIVE,
      },
    });
  },

  getFieldTypes() {
    return appConfig.agent.fieldTypeList;
  },
};
