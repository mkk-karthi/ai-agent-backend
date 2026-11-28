import { env } from "../config/env";
import { prisma } from "../config/prisma";
import type { AiToolsRegistry, SearchResultItem, ToolDefinition } from "../types/ai.types";
import logger from "./logger";
import { isAbortLikeError } from "./request";

export type { AiToolsRegistry };

/**
 * Creates a combined abort signal combining an optional user-triggered cancellation
 * signal with a hard network timeout.
 */
function createRequestSignal(timeoutMs: number, userSignal?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!userSignal) {
    return timeoutSignal;
  }
  if (userSignal.aborted) {
    return userSignal;
  }
  return AbortSignal.any([userSignal, timeoutSignal]);
}

/**
 * Determines whether an error is caused by user abort / stream cancellation.
 */
function isAbortException(error: unknown, signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted) || isAbortLikeError(error);
}

async function loadAttachmentText(attachmentId: string) {
  const attachment = await prisma.messageAttachment.findUnique({
    where: { id: attachmentId },
    select: { id: true, originalName: true, extractedText: true },
  });

  if (!attachment || !attachment.extractedText) {
    return null;
  }

  return {
    originalName: attachment.originalName,
    extractedText: attachment.extractedText,
  };
}

/**
 * Searches the web using Jina's reader/search API.
 */
async function searchWithJina(
  query: string,
  maxResults: number,
  signal?: AbortSignal,
): Promise<SearchResultItem[]> {
  const url = `https://s.jina.ai/${encodeURIComponent(query)}`;
  const requestSignal = createRequestSignal(8000, signal);

  const response = await fetch(url, {
    method: "GET",
    headers: {
      Accept: "application/json",
      "X-No-Cache": "true",
    },
    signal: requestSignal,
  });

  if (!response.ok) {
    throw new Error(`Jina search HTTP ${response.status}`);
  }

  const data = (await response.json()) as { data?: Array<{ title?: string; url?: string; description?: string; content?: string }> };
  const items = Array.isArray(data?.data) ? data.data : [];

  return items.slice(0, maxResults).map((item) => ({
    title: item.title || "",
    url: item.url || "",
    content: item.description || (item.content ? item.content.slice(0, 800) : ""),
    score: 1,
  }));
}

/**
 * Scrapes DuckDuckGo HTML results as a zero-configuration fallback.
 */
async function searchWithDuckDuckGo(
  query: string,
  maxResults: number,
  signal?: AbortSignal,
): Promise<SearchResultItem[]> {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const requestSignal = createRequestSignal(8000, signal);

  const response = await fetch(url, {
    method: "GET",
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    },
    signal: requestSignal,
  });

  if (!response.ok) {
    throw new Error(`DuckDuckGo HTTP ${response.status}`);
  }

  const html = await response.text();
  const results: SearchResultItem[] = [];
  const resultRegex =
    /<a class="result__a"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;

  let match: RegExpExecArray | null;
  while ((match = resultRegex.exec(html)) !== null && results.length < maxResults) {
    let rawUrl = match[1] || "";
    const uddgMatch = rawUrl.match(/uddg=([^&]+)/);
    if (uddgMatch && uddgMatch[1]) {
      try {
        rawUrl = decodeURIComponent(uddgMatch[1]);
      } catch {
        // preserve raw URL if decoding fails
      }
    }

    const cleanTitle = (match[2] || "").replace(/<[^>]+>/g, "").trim();
    const cleanSnippet = (match[3] || "").replace(/<[^>]+>/g, "").trim();

    if (rawUrl && cleanTitle) {
      results.push({
        title: cleanTitle,
        url: rawUrl,
        content: cleanSnippet,
        score: 1,
      });
    }
  }

  return results;
}

/**
 * Free web search fallback: tries Jina first, then DuckDuckGo.
 */
async function freeWebSearch(
  query: string,
  maxResults: number,
  signal?: AbortSignal,
): Promise<SearchResultItem[]> {
  if (signal?.aborted) {
    return [];
  }

  // Attempt 1: Jina
  try {
    const results = await searchWithJina(query, maxResults, signal);
    if (results.length > 0) return results;
  } catch (error) {
    if (isAbortException(error, signal)) {
      logger.warn("[Tool: web_search] Jina search aborted by user.");
      throw error;
    }
    logger.warn("[Tool: web_search] Jina search failed, falling back to DuckDuckGo:", error instanceof Error ? error.message : error);
  }

  if (signal?.aborted) {
    return [];
  }

  // Attempt 2: DuckDuckGo
  try {
    const results = await searchWithDuckDuckGo(query, maxResults, signal);
    if (results.length > 0) return results;
  } catch (error) {
    if (isAbortException(error, signal)) {
      logger.warn("[Tool: web_search] DuckDuckGo search aborted by user.");
      throw error;
    }
    logger.error("[Tool: web_search] DuckDuckGo search failed:", error instanceof Error ? error.message : error);
  }

  return [];
}

/**
 * Executes Tavily search when an API key is configured.
 */
async function searchWithTavily(
  query: string,
  maxResults: number,
  signal?: AbortSignal,
): Promise<{ answer: string | null; results: SearchResultItem[] } | null> {
  const apiKey = env.TAVILY_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }

  const requestSignal = createRequestSignal(10000, signal);

  try {
    const response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: "advanced",
        max_results: maxResults,
        include_answer: true,
        include_raw_content: false,
      }),
      signal: requestSignal,
    });

    if (response.ok) {
      const data = (await response.json()) as { answer?: string; results?: Array<{ title: string; url: string; content: string; score?: number }> };
      return {
        answer: data.answer ?? null,
        results: (data.results ?? []).map((item) => ({
          title: item.title,
          url: item.url,
          content: item.content,
          score: item.score,
        })),
      };
    }

    logger.warn(`[Tool: web_search] Tavily returned status ${response.status}, falling back to free search.`);
    return null;
  } catch (error) {
    if (isAbortException(error, signal)) {
      logger.warn("[Tool: web_search] Tavily search aborted by user.");
      throw error;
    }
    logger.error("[Tool: web_search] Tavily request failed, falling back to free search:", error instanceof Error ? error.message : error);
    return null;
  }
}

export const aiTools: AiToolsRegistry = {
  webSearchTool: {
    name: "web_search",
    description:
      "Search the web for current, live, and up-to-date information. Use this whenever the user asks about recent news, current events, live data, elections, weather, or any factual information that may have changed.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "The search query. For time-sensitive queries, include the relevant year, month, or location to get the most accurate and up-to-date results.",
        },
        max_results: {
          type: "number",
          description: "Maximum number of search results. Default is 5.",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },

    async execute(args, signal?: AbortSignal) {
      if (signal?.aborted) {
        throw new Error("Web search aborted by user");
      }

      const query = typeof args.query === "string" ? args.query.trim() : "";
      if (!query) {
        throw new Error("query is required");
      }

      const maxResults = Math.min(Math.max(1, Number(args.max_results ?? 5)), 20);

      // Primary: Tavily (if configured)
      const tavilyResult = await searchWithTavily(query, maxResults, signal);
      if (tavilyResult) {
        return tavilyResult;
      }

      if (signal?.aborted) {
        throw new Error("Web search aborted by user");
      }

      // Fallback: Free search (Jina -> DuckDuckGo)
      const results = await freeWebSearch(query, maxResults, signal);
      return {
        answer: null,
        results,
      };
    },
  },

  searchAttachmentTool: {
    name: "search_attachment",
    description:
      "Search for keywords, phrases, or topics within an uploaded document attachment. Returns matching lines and paragraphs with line numbers.",
    parameters: {
      type: "object",
      properties: {
        attachmentId: {
          type: "string",
          description: "The unique ID of the attachment to search within",
        },
        query: {
          type: "string",
          description: "The keyword, phrase, or topic to search for",
        },
        max_results: {
          type: "number",
          description: "Maximum number of matching sections to return (default 5)",
        },
      },
      required: ["attachmentId", "query"],
      additionalProperties: false,
    },

    async execute(args, signal?: AbortSignal) {
      if (signal?.aborted) {
        throw new Error("Attachment search aborted by user");
      }

      const attachmentId = typeof args.attachmentId === "string" ? args.attachmentId.trim() : "";
      const query = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
      const maxResults = Math.min(Math.max(1, Number(args.max_results ?? 5)), 20);

      if (!attachmentId || !query) {
        throw new Error("attachmentId and query are required");
      }

      const attachment = await loadAttachmentText(attachmentId);
      if (!attachment) {
        return {
          error: "Attachment not found or has no extracted text content",
          results: [],
        };
      }

      const lines = attachment.extractedText.split(/\r?\n/);
      const matches: Array<{ lineNumber: number; snippet: string }> = [];

      for (let i = 0; i < lines.length && matches.length < maxResults; i++) {
        if (signal?.aborted) {
          throw new Error("Attachment search aborted by user");
        }

        const line = lines[i];
        if (line && line.toLowerCase().includes(query)) {
          const start = Math.max(0, i - 2);
          const end = Math.min(lines.length - 1, i + 2);
          const snippetLines = lines
            .slice(start, end + 1)
            .map((l, idx) => `[L${start + idx + 1}] ${l}`);

          matches.push({
            lineNumber: i + 1,
            snippet: snippetLines.join("\n"),
          });
          i = end;
        }
      }

      return {
        attachmentName: attachment.originalName,
        totalMatches: matches.length,
        results: matches,
      };
    },
  },

  readAttachmentSectionTool: {
    name: "read_attachment_section",
    description:
      "Read a specific line range or slice from an uploaded document attachment for detailed inspection.",
    parameters: {
      type: "object",
      properties: {
        attachmentId: {
          type: "string",
          description: "The unique ID of the attachment to read from",
        },
        start_line: {
          type: "number",
          description: "The 1-based starting line number to begin reading",
        },
        line_count: {
          type: "number",
          description: "The number of lines to read (default 100, max 250)",
        },
      },
      required: ["attachmentId", "start_line"],
      additionalProperties: false,
    },

    async execute(args, signal?: AbortSignal) {
      if (signal?.aborted) {
        throw new Error("Attachment read aborted by user");
      }

      const attachmentId = typeof args.attachmentId === "string" ? args.attachmentId.trim() : "";
      const startLine = Math.max(1, Number(args.start_line ?? 1));
      const lineCount = Math.min(Math.max(1, Number(args.line_count ?? 100)), 250);

      if (!attachmentId) {
        throw new Error("attachmentId is required");
      }

      const attachment = await loadAttachmentText(attachmentId);
      if (!attachment) {
        return {
          error: "Attachment not found or has no extracted text content",
          content: "",
        };
      }

      const lines = attachment.extractedText.split(/\r?\n/);
      const totalLines = lines.length;
      const startIndex = startLine - 1;
      const endIndex = Math.min(totalLines, startIndex + lineCount);

      if (startIndex >= totalLines) {
        return {
          attachmentName: attachment.originalName,
          totalLines,
          message: `start_line (${startLine}) exceeds total line count (${totalLines})`,
          content: "",
        };
      }

      const sliceLines = lines
        .slice(startIndex, endIndex)
        .map((line, idx) => `[L${startIndex + idx + 1}] ${line}`);

      return {
        attachmentName: attachment.originalName,
        startLine,
        endLine: endIndex,
        totalLines,
        content: sliceLines.join("\n"),
      };
    },
  },
};

export default aiTools;
