export interface SaveMessageInput {
  conversationId: string;
  userId: string;
  providerId: number;
  modelId: number;
  role: "SYSTEM" | "USER" | "ASSISTANT" | "TOOL";
  message: string;
  parentId?: string | null;
  status?: "ACTIVE" | "DRAFT";
  isError?: boolean;
  toolCall?: {
    toolType: string;
    toolRequest: string;
    toolResponse: string;
    isError?: boolean;
  };
  tokenUsage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  attachments?: Array<{
    originalName: string;
    storedName: string;
    mimeType: string;
    size: number;
    path: string;
    extractedText?: string | null;
  }>;
}

export interface SaveToolExecutionsParams {
  conversationId: string;
  userId: string;
  providerId: number;
  modelId: number;
  lastMessageId?: string | null;
  triggerRole?: "ASSISTANT" | "SYSTEM";
  triggerContent?: string;
  triggerUsage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  status?: "ACTIVE" | "DRAFT";
  tools: Array<{
    name: string;
    args: string;
    response: string;
    isError?: boolean;
    tokenUsage?: {
      promptTokens?: number;
      completionTokens?: number;
      totalTokens?: number;
    };
  }>;
}
