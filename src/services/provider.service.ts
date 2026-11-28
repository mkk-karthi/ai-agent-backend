import { ModelTypes, Prisma, Status } from "@prisma/client";
import { prisma } from "../config/prisma";
import type { tokenUsageInput, updateProviderInput } from "../modules/provider.schema";
import type { TokenUsageResult } from "../types/provider.types";
import { decryption, encryption } from "../utils/cryptoUtils";
import { ApiError } from "../utils/api-error";
import { AiService } from "./ai.service";
import { appConfig } from "../config/app.config";
import { redisStore } from "../utils/redis-store";

export const providerService = {
  async getProviders(isAdmin = false) {
    const cacheKey = isAdmin
      ? appConfig.redis.keys.providersAdmin
      : appConfig.redis.keys.providersActive;
    const cached = await redisStore.get<unknown[]>(cacheKey, { optional: true });
    if (cached) return cached;

    const providers = await prisma.provider.findMany({
      where: {
        deletedAt: null,
        ...(isAdmin ? {} : { status: Status.ACTIVE, token: { not: null } }),
      },
      select: {
        id: true,
        name: true,
        status: true,
        ...(isAdmin
          ? { token: true, maxHourlyTokens: true, maxDailyTokens: true, maxMonthlyTokens: true }
          : {}),
        models: {
          where: {
            deletedAt: null,
            ...(isAdmin ? {} : { status: Status.ACTIVE, type: ModelTypes.TEXT }),
          },
          select: {
            id: true,
            modelName: true,
            type: true,
            status: true,
          },
          orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        },
      },
      orderBy: {
        id: "asc",
      },
    });

    const result = isAdmin
      ? providers.map((p) => ({
          ...p,
          hasToken: Boolean(p.token),
          token: null,
        }))
      : providers;

    await redisStore.set(cacheKey, result, appConfig.redis.cacheTtlSeconds.providers, {
      optional: true,
    });
    return result;
  },

  async getProviderLimits(userId: string) {
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const oneMonthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const providers = await prisma.provider.findMany({
      where: {
        deletedAt: null,
        status: "ACTIVE",
      },
      select: {
        id: true,
        name: true,
        maxHourlyTokens: true,
        maxDailyTokens: true,
        maxMonthlyTokens: true,
      },
      orderBy: {
        id: "asc",
      },
    });

    const usages = await prisma.$queryRaw<
      Array<{
        providerId: number;
        usedHourly: number;
        usedDaily: number;
        usedMonthly: number;
      }>
    >`
      SELECT 
        cm."providerId", 
        SUM(CASE WHEN tu."createdAt" >= ${oneHourAgo} THEN tu."totalTokens" ELSE 0 END)::INT as "usedHourly",
        SUM(CASE WHEN tu."createdAt" >= ${oneDayAgo} THEN tu."totalTokens" ELSE 0 END)::INT as "usedDaily",
        SUM(CASE WHEN tu."createdAt" >= ${oneMonthAgo} THEN tu."totalTokens" ELSE 0 END)::INT as "usedMonthly"
      FROM "token_usage" tu
      JOIN "conversation_messages" cm ON tu."conversationMessageId" = cm."id"
      WHERE tu."createdAt" >= ${oneMonthAgo} AND cm."userId" = ${userId}::uuid
      GROUP BY cm."providerId"
    `;

    const usageMap = new Map<
      number,
      { usedHourly: number; usedDaily: number; usedMonthly: number }
    >();
    for (const u of usages) {
      usageMap.set(u.providerId, {
        usedHourly: u.usedHourly || 0,
        usedDaily: u.usedDaily || 0,
        usedMonthly: u.usedMonthly || 0,
      });
    }

    return providers.map((p) => {
      const u = usageMap.get(p.id);
      return {
        id: p.id,
        name: p.name,
        maxHourlyTokens: p.maxHourlyTokens,
        usedHourlyTokens: u?.usedHourly ?? 0,
        maxDailyTokens: p.maxDailyTokens,
        dailyTokensUsed: u?.usedDaily ?? 0,
        maxMonthlyTokens: p.maxMonthlyTokens,
        monthlyTokensUsed: u?.usedMonthly ?? 0,
      };
    });
  },

  async updateModelStatus(id: number, status: Status) {
    const model = await prisma.model.findUnique({ where: { id } });
    if (!model) throw new ApiError(400, "Invalid Id");

    await prisma.model.update({ where: { id }, data: { status } });
    await redisStore.del(
      [appConfig.redis.keys.providersActive, appConfig.redis.keys.providersAdmin],
      { optional: true },
    );
  },

  async updateProvider(id: number, input: updateProviderInput) {
    const provider = await prisma.provider.findUnique({ where: { id } });
    if (!provider) throw new ApiError(404, "Provider not found.");

    const update: Prisma.ProviderUpdateInput = {};

    if (input.status) update.status = input.status;

    const hasLimitField =
      input.maxHourlyTokens !== undefined ||
      input.maxDailyTokens !== undefined ||
      input.maxMonthlyTokens !== undefined;

    if (hasLimitField) {
      const monthly = input.maxMonthlyTokens ?? null;
      // Cascade Monthly -> Daily -> Hourly when inner windows are left empty
      const daily = input.maxDailyTokens ?? monthly;
      const hourly = input.maxHourlyTokens ?? daily;

      if (input.maxMonthlyTokens !== undefined) update.maxMonthlyTokens = monthly;
      if (input.maxDailyTokens !== undefined || monthly !== null) update.maxDailyTokens = daily;
      if (input.maxHourlyTokens !== undefined || daily !== null) update.maxHourlyTokens = hourly;
    }

    if (
      input.token &&
      ((input.status && input.status === "ACTIVE") ||
        (!input.status && provider.status === "ACTIVE"))
    ) {
      await AiService.validateProviderCredentials({
        token: input.token,
        baseUrl: provider.baseUrl,
        headers: provider.headers,
      });

      update.token = encryption(input.token);
    }

    if (Object.keys(update).length > 0) {
      await prisma.provider.update({
        where: { id },
        data: update,
      });
      await redisStore.del(
        [appConfig.redis.keys.providersActive, appConfig.redis.keys.providersAdmin],
        { optional: true },
      );
    }
  },

  async syncModels(id: number) {
    const provider = await prisma.provider.findUnique({ where: { id } });
    if (!provider) throw new ApiError(404, "Provider not found.");
    if (!provider.token)
      throw new ApiError(400, "Please add a valid API key before syncing models.");
    if (provider.status !== "ACTIVE") {
      throw new ApiError(400, "Please activate the provider before syncing models.");
    }

    const modelsData = await AiService.fetchModelsList({
      token: decryption(provider.token),
      baseUrl: provider.baseUrl,
      headers: provider.headers,
    });

    if (modelsData && modelsData.length > 0) {
      const existingModels = await prisma.model.findMany({
        where: { providerId: id },
      });
      const existingMap = new Map(existingModels.map((m) => [m.modelKey, m]));
      const matchedKeys = new Set<string>();

      for (const model of modelsData) {
        if (!model.id) continue;
        const name = model.id.toLowerCase();

        let type;
        // filter out non-stable strings
        if (
          name.includes("experimental") ||
          name.includes("-exp") ||
          name.includes("preview") ||
          name.includes("tunedmodels") ||
          name.includes("deprecated") ||
          name.includes("legacy") ||
          name.includes("-latest") ||
          name.includes("gemma") ||
          name.includes("embedding") ||
          name.includes("-search") ||
          /-\d{4}/.test(name)
        )
          continue;

        // filter gemini/gpt no needed models
        if (
          (provider.id == 1 && name.includes("gemini-2")) ||
          name.includes("aqa") ||
          name.includes("live")
        ) {
          continue;
        } else if (
          provider.id == 2 &&
          (name.includes("chatgpt-") ||
            name.includes("-pro") ||
            name.includes("-codex") ||
            name.includes("davinci") ||
            name.includes("o1") ||
            name.includes("o2") ||
            name.includes("o3") ||
            name.includes("o4"))
        ) {
          continue;
        } else if (
          provider.name.toLowerCase() === "groq" &&
          (name.includes("llama-guard") ||
            name.includes("prompt-guard") ||
            name.includes("playai-tts") ||
            name.includes("orpheus") ||
            name.includes("canopylabs"))
        ) {
          continue;
        }

        if (name.includes("video") || name.includes("omni") || name.includes("sora")) {
          type = ModelTypes.VIDEO;
        } else if (
          name.includes("imagen") ||
          name.includes("-image") ||
          name.includes("-banana") ||
          name.includes("dall-e-")
        ) {
          type = ModelTypes.IMAGE;
        } else if (
          name.includes("audio") ||
          name.includes("lyria") ||
          name.includes("realtime") ||
          name.includes("transcribe") ||
          name.includes("speech") ||
          name.includes("voice") ||
          name.includes("-tts") ||
          name.includes("whisper")
        ) {
          type = ModelTypes.AUDIO;
        } else {
          type = ModelTypes.TEXT;
        }

        // currently migrate text models only
        if (type == ModelTypes.TEXT) {
          const modelKey = model.id.replace(/^models\//, "");
          matchedKeys.add(modelKey);
          const existModel = existingMap.get(modelKey);
          const modelName =
            (model as { name?: string }).name ||
            (model as { display_name?: string }).display_name ||
            model.id;

          if (existModel) {
            // Restore deletedAt to null if returned by provider catalog and keep status
            await prisma.model.update({
              where: { modelKey, providerId: id },
              data: {
                modelName,
                type: type || ModelTypes.TEXT,
                deletedAt: null,
                status: existModel.status === Status.INACTIVE ? Status.INACTIVE : Status.ACTIVE,
              },
            });
          } else {
            await prisma.model.create({
              data: {
                modelKey,
                modelName,
                providerId: id,
                type: type || ModelTypes.TEXT,
                status: Status.ACTIVE,
              },
            });
          }
        }
      }

      // Expired and removed models no longer returned in provider catalog update to deletedAt
      for (const existing of existingModels) {
        if (!matchedKeys.has(existing.modelKey) && !existing.deletedAt) {
          await prisma.model.update({
            where: { id: existing.id },
            data: {
              status: Status.INACTIVE,
              deletedAt: new Date(),
            },
          });
        }
      }
      await redisStore.del(
        [appConfig.redis.keys.providersActive, appConfig.redis.keys.providersAdmin],
        { optional: true },
      );
    }
  },

  async getUsageTokens({ type, limit, userId }: tokenUsageInput) {
    let select = Prisma.empty;
    let where = Prisma.empty;

    if (type === "day") {
      select = Prisma.sql`SELECT DATE_TRUNC('day', "createdAt") AS date, SUM("totalTokens")::INT AS "totalTokens"`;
    } else if (type === "week") {
      select = Prisma.sql`SELECT DATE_TRUNC('week', "createdAt") AS date, SUM("totalTokens")::INT AS "totalTokens"`;
    }

    if (userId) {
      where = Prisma.sql`WHERE "userId" = ${userId}`;
    }

    if (select) {
      const usages: TokenUsageResult[] =
        await prisma.$queryRaw`${select} FROM "token_usage" ${where} GROUP BY date ORDER BY date DESC LIMIT ${limit};`;

      const data: { text: string; total: number; date: string }[] = [];
      const formatter = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

      // fill empty dates
      const d = new Date();
      d.setUTCHours(0, 0, 0, 0);
      if (type === "week") {
        d.setDate(d.getDate() - d.getDay() + (d.getDay() === 0 ? -6 : 1) + 7);
      } else {
        d.setDate(d.getDate() + 1);
      }

      for (let i = 0; i < limit; i++) {
        if (type === "week") {
          d.setDate(d.getDate() - 7);
        } else {
          d.setDate(d.getDate() - 1);
        }

        const usage = usages.find((v) => v.date.toISOString() === d.toISOString());

        if (usage) {
          data.push({
            text: (i + 1).toString(),
            date: formatter.format(usage.date).toUpperCase(),
            total: usage.totalTokens,
          });
        } else {
          data.push({
            text: (i + 1).toString(),
            date: formatter.format(d).toUpperCase(),
            total: 0,
          });
        }
      }

      data.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));

      return data.map((v) => ({ label: v.date, value: v.total }));
    } else {
      return { data: [], labels: [] };
    }
  },

  async getProviderUsage(providerId: number) {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        _count: {
          select: {
            tokenUsages: {
              where: {
                model: {
                  providerId,
                },
              },
            },
          },
        },
      },
      where: {
        status: "ACTIVE",
        role: { not: "ADMIN" },
      },
    });
    const result = users.reduce(
      (res, item) => ({
        active: item._count.tokenUsages > 0 ? res.active + 1 : res.active,
        inactive: item._count.tokenUsages === 0 ? res.inactive + 1 : res.inactive,
      }),
      { active: 0, inactive: 0 },
    );

    return result;
  },

  async getModelUsage(providerId?: number) {
    const whereCondition: Prisma.ModelWhereInput = {
      status: "ACTIVE",
      provider: { status: "ACTIVE" },
    };
    if (providerId) {
      whereCondition.providerId = providerId;
    }

    const result = await prisma.model.findMany({
      select: {
        id: true,
        modelName: true,
        provider: {
          select: { name: true },
        },
        _count: {
          select: {
            tokenUsages: true,
          },
        },
      },
      where: whereCondition,
      orderBy: {
        tokenUsages: {
          _count: "desc",
        },
      },
      take: 5,
    });

    return result.map((v) => ({
      label: v.modelName,
      value: v._count.tokenUsages,
      provider: v.provider?.name,
    }));
  },

  async getDashboardStats() {
    const [
      totalUsers,
      activeUsers,
      totalConversations,
      tokenStats,
      activeTools,
      totalTools,
      activeAgents,
      totalAgents,
    ] = await prisma.$transaction([
      prisma.user.count({ where: { role: { not: "ADMIN" } } }),
      prisma.user.count({ where: { role: { not: "ADMIN" }, status: "ACTIVE" } }),
      prisma.conversation.count({ where: { status: "ACTIVE" } }),
      prisma.tokenUsage.aggregate({
        _sum: {
          totalTokens: true,
          promptTokens: true,
          outputTokens: true,
        },
      }),
      prisma.tool.count({ where: { status: "ACTIVE" } }),
      prisma.tool.count(),
      prisma.agent.count({ where: { status: "ACTIVE" } }),
      prisma.agent.count(),
    ]);

    return {
      totalUsers,
      activeUsers,
      totalConversations,
      totalTokens: tokenStats._sum.totalTokens ?? 0,
      promptTokens: tokenStats._sum.promptTokens ?? 0,
      outputTokens: tokenStats._sum.outputTokens ?? 0,
      activeTools,
      totalTools,
      activeAgents,
      totalAgents,
    };
  },
};
