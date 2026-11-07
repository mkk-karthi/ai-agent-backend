import { AgentFieldType } from "@prisma/client";
import { prisma } from "../config/prisma";
import { ApiError } from "./api-error";
import path from "path";
import { appConfig } from "../config/app.config";

const DOCUMENT_EXTENSIONS =
  appConfig.agent.fieldTypeConfigs[AgentFieldType.DOCUMENT]["allowedExtensions"] ?? [];
const IMAGE_EXTENSIONS =
  appConfig.agent.fieldTypeConfigs[AgentFieldType.IMAGE]["allowedExtensions"] ?? [];

export async function validateAgentSubmission(
  agentId: number,
  submittedDetails?: Record<string, unknown>,
  files?: Express.Multer.File[],
) {
  const agent = await prisma.agent.findFirst({
    where: {
      id: agentId,
      status: "ACTIVE",
      deletedAt: null,
      tool: {
        status: "ACTIVE",
        deletedAt: null,
      },
    },
    include: {
      inputFields: {
        orderBy: { sortOrder: "asc" },
      },
    },
  });

  if (!agent) {
    throw new ApiError(400, "Selected agent does not exist, is inactive, or its tool is inactive");
  }

  const details = submittedDetails || {};
  const uploadedFilesMap = new Map<string, Express.Multer.File>();

  if (files && files.length > 0) {
    for (const file of files) {
      if (file.size > appConfig.upload.maxFileSize) {
        throw new ApiError(
          400,
          `File "${file.originalname}" exceeds the ${Math.round(appConfig.upload.maxFileSize / (1024 * 1024))} MB maximum size limit`,
        );
      }
      // Match by fieldname if named by key, or by originalname
      uploadedFilesMap.set(file.fieldname, file);
      uploadedFilesMap.set(file.originalname, file);
    }
  }

  for (const field of agent.inputFields) {
    const rawVal = details[field.key];
    const isFileField = (appConfig.agent.fileFieldTypes as readonly AgentFieldType[]).includes(
      field.type,
    );

    // Required check
    if (field.isRequired) {
      if (isFileField) {
        const hasFile =
          uploadedFilesMap.has(field.key) ||
          (typeof rawVal === "string" && uploadedFilesMap.has(rawVal.trim())) ||
          (rawVal && typeof rawVal === "string" && rawVal.trim().length > 0);
        if (!hasFile) {
          throw new ApiError(400, `Field "${field.label}" is required`);
        }
      } else {
        if (
          rawVal === undefined ||
          rawVal === null ||
          (typeof rawVal === "string" && rawVal.trim().length === 0)
        ) {
          throw new ApiError(400, `Field "${field.label}" is required`);
        }
      }
    }

    // Type-specific validation
    if (rawVal !== undefined && rawVal !== null && String(rawVal).trim().length > 0) {
      if (field.type === AgentFieldType.SELECT) {
        const validOptions = Array.isArray(field.selectOptions)
          ? (field.selectOptions as string[])
          : [];
        if (validOptions.length > 0 && !validOptions.includes(String(rawVal))) {
          throw new ApiError(400, `Invalid option "${rawVal}" for field "${field.label}"`);
        }
      }
    }

    // File validation if file is uploaded or file name is provided for this field
    const file =
      uploadedFilesMap.get(field.key) ||
      (typeof rawVal === "string" ? uploadedFilesMap.get(rawVal.trim()) : undefined);
    const fileName = file ? file.originalname : typeof rawVal === "string" ? rawVal.trim() : null;

    if (fileName && isFileField) {
      const ext = path.extname(fileName).toLowerCase();
      if (!ext) {
        throw new ApiError(
          400,
          `Field "${field.label}" requires a valid file name with an extension`,
        );
      }

      if (field.type === AgentFieldType.DOCUMENT) {
        if (!DOCUMENT_EXTENSIONS.includes(ext)) {
          throw new ApiError(
            400,
            `Field "${field.label}" only accepts document files (${DOCUMENT_EXTENSIONS.join(", ")})`,
          );
        }
      } else if (field.type === AgentFieldType.IMAGE) {
        if (!IMAGE_EXTENSIONS.includes(ext)) {
          throw new ApiError(
            400,
            `Field "${field.label}" only accepts image files (${IMAGE_EXTENSIONS.join(", ")})`,
          );
        }
      } else if (field.type === AgentFieldType.FILE) {
        if (!Object.values(appConfig.upload.allowedExtensions).flat().includes(ext)) {
          throw new ApiError(400, `Field "${field.label}" has an unsupported file format: ${ext}`);
        }
      }
    }
  }

  return agent;
}
