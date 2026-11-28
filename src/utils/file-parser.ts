import fs from "fs";
import path from "path";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import mammoth from "mammoth";
import * as XLSX from "xlsx";
import { ApiError } from "./api-error";
import logger from "./logger";
import { appConfig } from "../config/app.config";
import type {
  FileParsingOptions,
  IAiFileParser,
  ParsedFileResult,
} from "../types/file-parser.types";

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
 * If standard programmatic parsing fails or yields no text,
 * automatically falls back to AI multimodal document parsing.
 */
export async function extractFileContent(
  filePath: string,
  mimeType: string,
  originalName: string,
  conversationId: string,
  userId: string,
  modelId?: number,
  aiService?: IAiFileParser,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) {
    throw new Error("File parsing aborted by user");
  }

  const ext = path.extname(filePath).toLowerCase();
  let extractedText = "";

  // PDF Parser
  if (mimeType === "application/pdf" || ext === ".pdf") {
    try {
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
          if (signal?.aborted) {
            throw new Error("File parsing aborted by user");
          }
          const page = await doc.getPage(i);
          const textContent = await page.getTextContent();
          const pageText = textContent.items.map((item: any) => item.str || "").join(" ");
          fullText += pageText + "\n";
        }
        extractedText = sanitizeText(fullText);
      } finally {
        await doc.destroy();
      }

      // If PDF has no extractable text layer (e.g. scanned/image slides), extract embedded page images
      if (!extractedText || extractedText.trim().length === 0) {
        if (signal?.aborted) {
          throw new Error("File parsing aborted by user");
        }
        const embeddedImages = extractJpegImagesFromPdf(buffer);
        if (embeddedImages.length > 0) {
          logger.info(
            `PDF "${originalName}" has no text layer. Extracted ${embeddedImages.length} embedded page images for AI vision OCR.`,
          );
          const aiParsed = await parseFileWithAiFallback(
            filePath,
            mimeType,
            originalName,
            userId,
            conversationId,
            modelId,
            aiService,
            buffer,
            embeddedImages,
            signal,
          );
          if (aiParsed && aiParsed.trim().length > 0) {
            return `[Attached Document (AI-Parsed): ${originalName}]\n${sanitizeText(aiParsed)}`;
          }
        }
      }
    } catch (pdfErr) {
      if (signal?.aborted || (pdfErr as any)?.name === "AbortError") {
        throw pdfErr;
      }
      logger.warn(
        `PDF parser failed for "${originalName}", will attempt fallback:`,
        pdfErr instanceof Error ? pdfErr.message : pdfErr,
      );
    }
  }

  // Word Document Parser (.docx)
  else if (
    mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    ext === ".docx"
  ) {
    try {
      const result = await mammoth.extractRawText({ path: filePath });
      extractedText = sanitizeText(result.value || "");
    } catch (docErr) {
      logger.warn(
        `Word parser failed for "${originalName}", will attempt fallback:`,
        docErr instanceof Error ? docErr.message : docErr,
      );
    }
  }

  // Excel Spreadsheet Parser (.xlsx, .xls)
  else if (
    mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    mimeType === "application/vnd.ms-excel" ||
    mimeType === "application/excel" ||
    mimeType === "application/x-excel" ||
    mimeType === "application/x-msexcel" ||
    ext === ".xlsx" ||
    ext === ".xls"
  ) {
    try {
      const result = parseExcelFile(filePath);
      extractedText = sanitizeText(result || "");
    } catch (excelErr) {
      logger.warn(
        `Excel parser failed for "${originalName}", will attempt fallback:`,
        excelErr instanceof Error ? excelErr.message : excelErr,
      );
    }
  }

  // Text & Code Formats
  else if (
    mimeType.startsWith("text/") ||
    mimeType === "application/json" ||
    mimeType === "application/xml" ||
    mimeType === "application/javascript" ||
    TEXT_EXTENSIONS.has(ext)
  ) {
    try {
      extractedText = sanitizeText(fs.readFileSync(filePath, "utf-8"));
    } catch (textErr) {
      logger.warn(
        `Text parser failed for "${originalName}", will attempt fallback:`,
        textErr instanceof Error ? textErr.message : textErr,
      );
    }
  }

  // Image Parser with Vision OCR
  else if (
    mimeType.startsWith("image/") ||
    appConfig.upload.allowedExtensions.IMAGE.includes(ext)
  ) {
    if (signal?.aborted) {
      throw new Error("File parsing aborted by user");
    }
    const imageBuffer = validateImageSafety(filePath, originalName);
    const parsed = await parseFileWithAiFallback(
      filePath,
      mimeType,
      originalName,
      userId,
      conversationId,
      modelId,
      aiService,
      imageBuffer,
      undefined,
      signal,
    );
    if (parsed && parsed.trim().length > 0) {
      return `[Attached Image Description & OCR: ${originalName}]\n${sanitizeText(parsed)}`;
    }
    logger.warn(`Vision OCR returned no text for image "${originalName}".`);
    return `[Attached image: ${originalName}]`;
  }

  // If local parser successfully extracted text, return it immediately
  if (extractedText && extractedText.trim().length > 0) {
    return extractedText;
  }

  if (signal?.aborted) {
    throw new Error("File parsing aborted by user");
  }

  // AI Document Parsing Fallback for all documents (scanned PDF, legacy .doc, empty/corrupt files, etc.)
  logger.info(
    `File "${originalName}" not parsed by local parser. Falling back to AI document parser.`,
  );
  const aiParsed = await parseFileWithAiFallback(
    filePath,
    mimeType,
    originalName,
    userId,
    conversationId,
    modelId,
    aiService,
    undefined,
    undefined,
    signal,
  );

  if (aiParsed && aiParsed.trim().length > 0) {
    return `[Attached Document (AI-Parsed): ${originalName}]\n${sanitizeText(aiParsed)}`;
  }

  logger.warn(`AI fallback returned no extracted content for "${originalName}".`);
  return `[Attached file: ${originalName}]`;
}

/**
 * Extracts structured table and sheet data from Excel spreadsheets (.xlsx, .xls)
 */
function parseExcelFile(filePath: string): string {
  const workbook = XLSX.readFile(filePath, { type: "file", cellDates: true });
  let extracted = "";

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const csv = XLSX.utils.sheet_to_csv(sheet);
    if (csv && csv.trim()) {
      extracted += `--- Sheet: ${sheetName} ---\n${csv.trim()}\n\n`;
    }
  }

  return extracted.trim();
}

/**
 * Uses the AI model to parse files (documents or images) when standard programmatic parsers could not handle them.
 */
async function parseFileWithAiFallback(
  filePath: string,
  mimeType: string,
  originalName: string,
  _userId: string,
  conversationId: string,
  _modelId?: number,
  aiService?: IAiFileParser,
  fileBuffer?: Buffer,
  imageBuffers?: Buffer[],
  signal?: AbortSignal,
): Promise<string | null> {
  if (signal?.aborted) {
    throw new Error("File parsing aborted by user");
  }

  if (!fs.existsSync(filePath)) {
    logger.warn(`Target file not found for "${originalName}".`);
    return null;
  }
  const buffer = fileBuffer || fs.readFileSync(filePath);

  let service = aiService;
  if (!service && _modelId && _userId) {
    try {
      const { AiService } = await import("../services/ai.service.js");
      const dynamicService = new AiService(_modelId, _userId);
      await dynamicService.init();
      service = dynamicService;
    } catch (err) {
      if (signal?.aborted || (err as any)?.name === "AbortError") {
        throw err;
      }
      logger.warn(
        `Failed to initialize AiService for file "${originalName}":`,
        err instanceof Error ? err.message : err,
      );
      return null;
    }
  }

  if (!service) {
    logger.warn(`AI file parser unavailable for file "${originalName}".`);
    return null;
  }

  try {
    return await service.parseFileWithAi({
      conversationId,
      fileBuffer: buffer,
      mimeType,
      originalName,
      imageBuffers,
      signal,
    });
  } catch (err: any) {
    if (signal?.aborted || err?.name === "AbortError" || err?.name === "APIUserAbortError") {
      throw err;
    }
    logger.warn(
      `AI parsing failed for "${originalName}":`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}

/**
 * Extracts raw embedded JPEG image buffers from a PDF file.
 * Handles scanned PDFs and slide decks where pages are stored as DCTDecode streams.
 */
export function extractJpegImagesFromPdf(pdfBuffer: Buffer): Buffer[] {
  const images: Buffer[] = [];
  let pos = 0;
  const streamMarker = Buffer.from("stream");
  const endStreamMarker = Buffer.from("endstream");
  const eoiMarker = Buffer.from([0xff, 0xd9]);

  while (pos < pdfBuffer.length) {
    const streamIdx = pdfBuffer.indexOf(streamMarker, pos);
    if (streamIdx === -1) break;

    let start = streamIdx + 6;
    if (pdfBuffer[start] === 0x0d && pdfBuffer[start + 1] === 0x0a) {
      start += 2;
    } else if (pdfBuffer[start] === 0x0a) {
      start += 1;
    }

    const end = pdfBuffer.indexOf(endStreamMarker, start);
    if (end === -1) break;

    // Check if the stream starts with JPEG SOI (0xFF, 0xD8, 0xFF)
    if (
      pdfBuffer[start] === 0xff &&
      pdfBuffer[start + 1] === 0xd8 &&
      pdfBuffer[start + 2] === 0xff
    ) {
      const eoi = pdfBuffer.lastIndexOf(eoiMarker, end);
      if (eoi !== -1 && eoi >= start) {
        const jpegBuf = pdfBuffer.subarray(start, eoi + 2);
        if (jpegBuf.length > 5120) {
          images.push(jpegBuf);
        }
      }
    }
    pos = end + 9;
  }
  return images;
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

/**
 * Bounded concurrent extraction of uploaded files with graceful fallback.
 * Uses a concurrency limit (default 3) to process files in parallel without overwhelming CPU/memory,
 * while honoring AbortSignal.
 */
export async function parseFilesConcurrently(
  files: Express.Multer.File[],
  options: FileParsingOptions,
  aiService?: IAiFileParser,
): Promise<ParsedFileResult[]> {
  const { conversationId, userId, modelId, signal, maxConcurrency = 3 } = options;
  if (!files || files.length === 0) return [];

  const results: ParsedFileResult[] = new Array(files.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (nextIndex < files.length) {
      if (signal?.aborted) break;
      const currentIndex = nextIndex++;
      const file = files[currentIndex];
      if (!file) continue;

      if (signal?.aborted) {
        results[currentIndex] = {
          file,
          extractedText: `[Attached file: ${file.originalname}]`,
          isFallback: true,
        };
        continue;
      }

      try {
        const text = await extractFileContent(
          file.path,
          file.mimetype,
          file.originalname,
          conversationId,
          userId,
          modelId,
          aiService,
          signal,
        );
        results[currentIndex] = {
          file,
          extractedText: text || `[Attached file: ${file.originalname}]`,
          isFallback: false,
        };
      } catch (err: any) {
        if (signal?.aborted) {
          results[currentIndex] = {
            file,
            extractedText: `[Attached file: ${file.originalname}]`,
            isFallback: true,
          };
          break;
        }
        logger.warn(
          `[FileParser] Extraction failed for "${file.originalname}", using fallback attachment placeholder:`,
          err?.message || err,
        );
        results[currentIndex] = {
          file,
          extractedText: `[Attached file: ${file.originalname}]`,
          isFallback: true,
        };
      }
    }
  }

  const poolSize = Math.min(files.length, Math.max(1, maxConcurrency));
  const workers = Array.from({ length: poolSize }, () => worker());
  await Promise.all(workers);

  // Fill in any slots if aborted early
  for (let i = 0; i < files.length; i++) {
    const fallbackFile = files[i];
    if (!results[i] && fallbackFile) {
      results[i] = {
        file: fallbackFile,
        extractedText: `[Attached file: ${fallbackFile.originalname}]`,
        isFallback: true,
      };
    }
  }

  return results;
}
