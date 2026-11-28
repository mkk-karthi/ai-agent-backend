import type { EstimateTokenOptions, EstimatedTokenUsage } from "../types/token.types";

/**
 * Common utility to calculate/estimate token usage for LLM requests
 * when the provider does not deliver the final usage chunk (e.g. on stream stop/abort).
 */
export function estimateTokenUsage(options: EstimateTokenOptions): EstimatedTokenUsage {
  const { messages = [], content = "", rawUsage } = options;

  let promptTokens = rawUsage?.promptTokens || 0;
  if (!promptTokens && messages.length > 0) {
    const totalPromptChars = messages.reduce((sum, msg) => {
      if (typeof msg.content === "string") {
        return sum + msg.content.length;
      }
      return sum;
    }, 0);
    // Estimate ~4 characters per token for input prompt context
    promptTokens = Math.max(1, Math.ceil(totalPromptChars / 4));
  }

  let completionTokens = rawUsage?.completionTokens || 0;
  if (!completionTokens && content.length > 0) {
    // Estimate ~3.5 characters per token for generated output
    completionTokens = Math.max(1, Math.ceil(content.length / 3.5));
  }

  const totalTokens = rawUsage?.totalTokens || promptTokens + completionTokens;

  return {
    promptTokens,
    completionTokens,
    totalTokens,
  };
}
