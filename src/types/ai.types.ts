import type OpenAI from "openai";

export interface ToolExecutionRecord {
  toolType: string;
  toolRequest: string;
  toolResponse: string;
  isError: boolean;
  messageContent: string;
}

export interface ToolExecutionResult {
  tool_call_id: string;
  name: string;
  arguments: Record<string, unknown>;
  result: unknown;
}

export interface ChatExecutionResult {
  content: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  toolCalls: unknown[];
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  lastMessageId?: string;
}

export interface GenerateOptions {
  tools?: {
    webSearch?: boolean;
    attachmentSearch?: boolean;
  };
  agentSystemPrompt?: string;
  systemPrompt?: string;
  messages: Array<{
    role: "system" | "user" | "assistant";
    content: string;
  }>;
  temperature?: number;
  maxTokens?: number;
  onChunk?: (v: string) => void;
  signal?: AbortSignal;
  conversationId?: string;
  lastMessageId?: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (args: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>;
}

export interface SearchResultItem {
  title: string;
  url: string;
  content: string;
  score?: number;
}

export interface AiToolsRegistry {
  webSearchTool: ToolDefinition;
  searchAttachmentTool: ToolDefinition;
  readAttachmentSectionTool: ToolDefinition;
  [key: string]: ToolDefinition;
}
