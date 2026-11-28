import type { MessageAttachment } from "@prisma/client";
import type { chatInput } from "../modules/conversation.schema";
import type { GenerateOptions } from "./ai.types";
import type { GeoHint } from "./common.types";
import type { AiService } from "../services/ai.service";

export interface StreamChatProps extends chatInput {
  type: "new" | "edit" | "retry";
  userId: string;
  files?: Express.Multer.File[];
  timezone?: string;
  locale?: string;
  geoHint?: GeoHint;
}

export interface ExecuteBackgroundStreamParams {
  conversationId: string;
  userId: string;
  conversationMessage: any;
  aiProvider: AiService;
  history: GenerateOptions["messages"];
  systemPrompt: string;
  agentSystemPrompt?: string;
  agentTemperature: number;
  agentMaxTokens: number;
  hasLargeAttachment: boolean;
  abortController: AbortController;
  rollback: { execute: () => Promise<void>; clear: () => void };
  attachmentsToRemove: MessageAttachment[];
  descendantIds: string[];
  providerId: number;
  numModelId: number;
}
