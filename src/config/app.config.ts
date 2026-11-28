import { AgentFieldType } from "@prisma/client";
import type { AgentFieldTypeConfig } from "../types/common.types";

export const appConfig = {
  appName: "MKK Agent",

  auth: {
    bcryptSaltRounds: 12,
    jwtAccessExpiresIn: "360m",
    jwtRefreshExpiresIn: "7d",
    verifyMailExpiresIn: 120, // in minutes
    resetPasswordExpiresIn: 5, // in minutes
  },

  conversations: {
    maxPinConversation: 5,
    maxHistoryMessages: 40,
  },

  stream: {
    redisStopChannel: "stream:stop:broadcast",
    dataKeyPrefix: "stream:data:",
    statusKeyPrefix: "stream:status:",
    pubsubChannelPrefix: "stream:pubsub:",
    ttlSeconds: 600, // 10 minutes
    activeTtlSeconds: 3600, // 1 hour
  },

  redis: {
    cacheTtlSeconds: {
      providers: 300, // 5 minutes
      userAuth: 300, // 5 minutes
    },
    keys: {
      providersActive: "cache:providers:active",
      providersAdmin: "cache:providers:admin",
      userAuth: (userId: string) => `cache:user:${userId}`,
      verifyEmailSession: (userId: string) => `session:verifyEmail:${userId}`,
      resetPasswordSession: (userId: string) => `session:resetPassword:${userId}`,
      refreshToken: (userId: string, tokenHash: string) => `refresh_token:${userId}:${tokenHash}`,
    },
  },

  ai: {
    maxToolLoopTimes: 10,
    defaultTemperature: 0.7,
    defaultMaxTokens: 4096,
    parserMaxTokens: 16384, // Max tokens for parsing files within 5MB upload limit
    retryBaseDelayMs: 1000,
  },

  upload: {
    maxFileSize: 5 * 1024 * 1024,
    maxFiles: 1,
    subdirs: {
      chat: "/user/chat",
      avatar: "/user/avatar",
      agent: "/admin/agent",
    },
    allowedMimeTypes: {
      DOC: [
        "application/pdf",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "text/plain",
        "text/markdown",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.ms-excel",
        "application/excel",
        "application/x-excel",
        "application/x-msexcel",
      ],
      IMAGE: ["image/png", "image/jpeg", "image/jpg", "image/webp"],
      OTHER: [
        "text/csv",
        "application/json",
        "application/xml",
        "text/xml",
        "text/html",
        "text/css",
        "application/javascript",
        "text/javascript",
      ],
    },
    allowedExtensions: {
      DOC: [".pdf", ".doc", ".docx", ".txt", ".md", ".xlsx", ".xls"],
      IMAGE: [".png", ".jpg", ".jpeg", ".webp"],
      OTHER: [".csv", ".json", ".xml", ".html", ".css", ".js", ".ts", ".py", ".sql", ".sh"],
    },
  },

  agent: {
    maxDynamicFields: 5,
    // Derived directly from Prisma database enum
    fieldTypes: Object.values(AgentFieldType),
    fileFieldTypes: [AgentFieldType.DOCUMENT, AgentFieldType.IMAGE, AgentFieldType.FILE] as const,
    fieldTypeConfigs: {
      [AgentFieldType.SMALL_TEXT]: {
        value: AgentFieldType.SMALL_TEXT,
        label: "Small Text",
        desc: "Single-line text input",
        isFileType: false,
      },
      [AgentFieldType.LONG_TEXT]: {
        value: AgentFieldType.LONG_TEXT,
        label: "Long Text",
        desc: "Multi-line text area",
        isFileType: false,
      },
      [AgentFieldType.DOCUMENT]: {
        value: AgentFieldType.DOCUMENT,
        label: "Document Upload",
        desc: "PDF, DOC, DOCX, TXT, Excel (Max 5MB)",
        isFileType: true,
        allowedExtensions: [".pdf", ".doc", ".docx", ".txt", ".md", ".xlsx", ".xls"],
      },
      [AgentFieldType.IMAGE]: {
        value: AgentFieldType.IMAGE,
        label: "Image Upload",
        desc: "PNG, JPG, JPEG (Max 5MB)",
        isFileType: true,
        allowedExtensions: [".png", ".jpg", ".jpeg", ".webp"],
      },
      [AgentFieldType.FILE]: {
        value: AgentFieldType.FILE,
        label: "General File Upload",
        desc: "Any supported format (Max 5MB)",
        isFileType: true,
        allowedExtensions: [
          ".pdf",
          ".doc",
          ".docx",
          ".txt",
          ".md",
          ".xlsx",
          ".xls",
          ".png",
          ".jpg",
          ".jpeg",
          ".webp",
          ".csv",
          ".json",
          ".xml",
          ".html",
          ".css",
          ".js",
          ".ts",
          ".py",
          ".sql",
          ".sh",
        ],
      },
      [AgentFieldType.SELECT]: {
        value: AgentFieldType.SELECT,
        label: "Select Box",
        desc: "Dropdown list with predefined options",
        isFileType: false,
      },
    } as Record<AgentFieldType, AgentFieldTypeConfig>,
    get fieldTypeList(): AgentFieldTypeConfig[] {
      return Object.values(this.fieldTypeConfigs);
    },
  },

  security: {
    encryptionAlgorithm: "aes-256-gcm" as const,
    whitelistPaths: ["/test", "/health", "/auth", "/shared", "/config"],
    rateLimit: {
      windowMs: 60 * 1000,
      max: 60,
    },
  },
};

export const publicConfig = {
  appName: appConfig.appName,
  upload: {
    maxFileSize: appConfig.upload.maxFileSize,
    maxFiles: appConfig.upload.maxFiles,
    allowedExtensions: appConfig.upload.allowedExtensions,
    allowedMimeTypes: appConfig.upload.allowedMimeTypes,
  },
  agent: {
    maxDynamicFields: appConfig.agent.maxDynamicFields,
    fieldTypes: appConfig.agent.fieldTypes,
    fieldTypeConfigs: appConfig.agent.fieldTypeConfigs,
    fieldTypeList: appConfig.agent.fieldTypeList,
  },
  ai: {
    defaultTemperature: appConfig.ai.defaultTemperature,
    defaultMaxTokens: appConfig.ai.defaultMaxTokens,
  },
};
