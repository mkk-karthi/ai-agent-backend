export interface EstimateTokenOptions {
  messages?: Array<{ role?: string; content?: string | unknown }>;
  content?: string;
  rawUsage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export interface EstimatedTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}
