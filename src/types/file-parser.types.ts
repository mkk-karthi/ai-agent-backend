export interface ParsedFileResult {
  file: Express.Multer.File;
  extractedText: string;
  isFallback?: boolean;
}

export interface FileParsingOptions {
  conversationId: string;
  userId: string;
  modelId?: number;
  signal?: AbortSignal;
  maxConcurrency?: number;
}

export interface ParseFileWithAiOptions {
  conversationId?: string;
  fileBuffer: Buffer;
  mimeType: string;
  originalName: string;
  imageBuffers?: Buffer[];
  signal?: AbortSignal;
}

export interface IAiFileParser {
  parseFileWithAi(params: ParseFileWithAiOptions): Promise<string | null>;
}
