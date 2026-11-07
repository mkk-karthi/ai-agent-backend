import fs from "fs";
import path from "path";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import mammoth from "mammoth";
import { ApiError } from "./api-error";
import logger from "./logger";
import { AiService } from "../services/ai.service";
import { appConfig } from "../config/app.config";

export const LARGE_DOCUMENT_CHAR_THRESHOLD = 100000;
export const OUTLINE_PREVIEW_CHARS = 10000;
const MAX_EXTRACTED_CHARS = 104857600;

const MAX_IMAGE_DIMENSION = 16384;
const MAX_IMAGE_PIXELS = 33000000;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const TEXT_EXTENSIONS = new Set([
  ".txt",
  ".md",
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
]);

/**
 * Extracts raw text or visual OCR from an uploaded file.
 */
export async function extractFileContent(
  filePath: string,
  mimeType: string,
  originalName: string,
  conversationId: string,
  userId: string,
  modelId?: number,
  aiService?: AiService,
): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();

  try {
    if (mimeType === "application/pdf" || ext === ".pdf") {
      const buffer = fs.readFileSync(filePath);
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(buffer),
        useSystemFonts: true,
        disableFontFace: true,
      });
      const doc = await loadingTask.promise;
      try {
        let fullText = "";
        for (let i = 1; i <= doc.numPages; i++) {
          const page = await doc.getPage(i);
          const textContent = await page.getTextContent();
          const pageText = textContent.items.map((item: any) => item.str || "").join(" ");
          fullText += pageText + "\n";
        }
        return sanitizeText(fullText);
      } finally {
        await doc.destroy();
      }
    }

    if (
      mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
      ext === ".docx"
    ) {
      const result = await mammoth.extractRawText({ path: filePath });
      return sanitizeText(result.value || "");
    }

    if (mimeType === "application/msword" || ext === ".doc") {
      throw new ApiError(
        400,
        `Legacy .doc format (${originalName}) is not supported. Please convert to .docx or .pdf.`,
      );
    }

    if (
      mimeType.startsWith("text/") ||
      mimeType === "application/json" ||
      mimeType === "application/xml" ||
      mimeType === "application/javascript" ||
      TEXT_EXTENSIONS.has(ext)
    ) {
      return sanitizeText(fs.readFileSync(filePath, "utf-8"));
    }

    if (mimeType.startsWith("image/") || appConfig.upload.allowedExtensions.IMAGE.includes(ext)) {
      return await parseImageWithVision(
        filePath,
        mimeType,
        originalName,
        userId,
        conversationId,
        modelId,
        aiService,
      );
    }

    throw new ApiError(400, `Unsupported file type for parsing: ${originalName}`);
  } catch (error: any) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      400,
      `Failed to parse file "${originalName}": ${error?.message || "Invalid or corrupt file"}`,
    );
  }
}

/**
 * Basic image validation: checks magic bytes, dimension sanity, and payload scanning.
 */
function validateImageSafety(filePath: string, originalName: string): Buffer {
  if (!fs.existsSync(filePath)) {
    throw new ApiError(400, `Image file not found: ${originalName}`);
  }

  const buffer = fs.readFileSync(filePath);
  if (buffer.length < 12) {
    throw new ApiError(400, `Corrupt or truncated image file: ${originalName}`);
  }

  const isPng = buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_MAGIC);
  const isJpeg =
    buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isWebp =
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP";

  if (!isPng && !isJpeg && !isWebp) {
    throw new ApiError(
      400,
      `Invalid image signature for "${originalName}". Only PNG, JPEG, and WEBP formats are supported.`,
    );
  }

  let width = 0;
  let height = 0;

  if (isPng && buffer.length >= 24) {
    width = buffer.readUInt32BE(16);
    height = buffer.readUInt32BE(20);
  } else if (isJpeg) {
    for (let i = 2; i < buffer.length - 8; i++) {
      if (buffer[i] === 0xff) {
        const marker = buffer[i + 1];
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          height = buffer.readUInt16BE(i + 5);
          width = buffer.readUInt16BE(i + 7);
          break;
        }
      }
    }
  } else if (isWebp && buffer.length >= 30) {
    const format = buffer.subarray(12, 16).toString("ascii");
    if (format === "VP8 ") {
      width = buffer.readUInt16LE(26) & 0x3fff;
      height = buffer.readUInt16LE(28) & 0x3fff;
    } else if (format === "VP8L" && buffer.length >= 25) {
      const b1 = buffer.readUInt8(21);
      const b2 = buffer.readUInt8(22);
      const b3 = buffer.readUInt8(23);
      const b4 = buffer.readUInt8(24);
      width = 1 + (((b2 & 0x3f) << 8) | b1);
      height = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
    } else if (format === "VP8X" && buffer.length >= 30) {
      width = 1 + buffer.readUIntLE(24, 3);
      height = 1 + buffer.readUIntLE(27, 3);
    }
  }

  if (
    width > MAX_IMAGE_DIMENSION ||
    height > MAX_IMAGE_DIMENSION ||
    width * height > MAX_IMAGE_PIXELS
  ) {
    throw new ApiError(
      400,
      `Image dimensions (${width}x${height}) in "${originalName}" exceed safe limit (max ${MAX_IMAGE_DIMENSION}x${MAX_IMAGE_DIMENSION}).`,
    );
  }

  return buffer;
}

async function parseImageWithVision(
  filePath: string,
  mimeType: string,
  originalName: string,
  userId: string,
  conversationId: string,
  modelId?: number,
  aiService?: AiService,
): Promise<string> {
  const imageBuffer = validateImageSafety(filePath, originalName);
  if (!userId || (!modelId && !aiService)) return `[Attached image: ${originalName}]`;

  try {
    let service = aiService;
    if (!service && modelId) {
      service = new AiService(modelId, userId);
      await service.init();
    }

    if (!service) {
      logger.warn("Failed to parse image with vision model: AiService not init");
      return `[Attached image: ${originalName}]`;
    }

    const parsedContent = await service.parseImageWithVision({
      conversationId,
      imageBuffer,
      mimeType,
      originalName,
    });

    if (parsedContent) {
      return `[Attached Image Description & OCR: ${originalName}]\n${sanitizeText(parsedContent)}`;
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
    logger.warn("Failed to parse image with vision model:", err);
  }

  return `[Attached image: ${originalName}]`;
}

function sanitizeText(raw: string): string {
  let cleaned = raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, "")
    .trim();

  if (cleaned.length > MAX_EXTRACTED_CHARS) {
    cleaned = `${cleaned.slice(0, MAX_EXTRACTED_CHARS)}\n...[Content truncated due to max configured length limit]`;
  }

  return cleaned;
}

export function formatFileContext(
  originalName: string,
  mimeType: string,
  extractedText: string,
): string {
  return `<attached_file name="${escapeXml(originalName)}" type="${escapeXml(mimeType)}">\n${extractedText}\n</attached_file>`;
}

export function formatFileOutline(
  id: string,
  originalName: string,
  mimeType: string,
  size: number,
  extractedText: string,
): string {
  const lineCount = extractedText.split(/\r?\n/).length;
  const preview = extractedText.slice(0, OUTLINE_PREVIEW_CHARS);
  const isTruncated = extractedText.length > OUTLINE_PREVIEW_CHARS;
  const sizeMb = (size / (1024 * 1024)).toFixed(2);

  return `
<attached_file_overview id="${escapeXml(id)}" name="${escapeXml(originalName)}" type="${escapeXml(mimeType)}" total_characters="${extractedText.length}" total_lines="${lineCount}">
[Large document (${sizeMb} MB, ${lineCount} lines). Showing initial preview below. Use "search_attachment" or "read_attachment_section" with attachmentId="${id}" to query more.]

--- Document Preview Beginning ---
${preview}${isTruncated ? "\n...[Additional document content omitted]" : ""}
--- Document Preview End ---
</attached_file_overview>`.trim();
}

function escapeXml(unsafe: string): string {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
