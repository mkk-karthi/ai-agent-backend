// src/ai/tools.ts

import { env } from "../config/env";
import type { ToolDefinition } from "../types/ai.types";
import logger from "./logger";

interface SearchResultItem {
  title: string;
  url: string;
  content: string;
  score?: number;
}

async function searchWithJina(query: string, maxResults: number): Promise<SearchResultItem[]> {
  const url = `https://s.jina.ai/${encodeURIComponent(query)}`;
  const response = await fetch(url, {
    method: "GET",
    headers: {
      Accept: "application/json",
      "X-No-Cache": "true",
    },
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    throw new Error(`Jina search HTTP ${response.status}`);
  }

  const data = (await response.json()) as any;
  const list = Array.isArray(data?.data) ? data.data : [];

  return list.slice(0, maxResults).map((item: any) => ({
    title: item.title || "",
    url: item.url || "",
    content: item.description || (item.content ? item.content.slice(0, 800) : ""),
    score: 1,
  }));
}

async function searchWithDuckDuckGo(
  query: string,
  maxResults: number,
): Promise<SearchResultItem[]> {
  const response = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
    method: "GET",
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    },
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    throw new Error(`DuckDuckGo HTTP ${response.status}`);
  }

  const html = await response.text();
  const results: SearchResultItem[] = [];
  const regex =
    /<a class="result__a"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(html)) !== null && results.length < maxResults) {
    let rawUrl = match[1] || "";
    const uddgMatch = rawUrl.match(/uddg=([^&]+)/);
    if (uddgMatch && uddgMatch[1]) {
      try {
        rawUrl = decodeURIComponent(uddgMatch[1]);
      } catch {
        // preserve original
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

async function freeWebSearch(query: string, maxResults: number): Promise<SearchResultItem[]> {
  try {
    const results = await searchWithJina(query, maxResults);
    if (results.length > 0) return results;
  } catch (err) {
    logger.warn("Jina free web search failed, falling back to DuckDuckGo:", err);
  }

  try {
    const results = await searchWithDuckDuckGo(query, maxResults);
    if (results.length > 0) return results;
  } catch (err) {
    logger.warn("DuckDuckGo free web search failed:", err);
  }

  return [];
}

import { prisma } from "../config/prisma";

export interface AiToolsRegistry {
  webSearchTool: ToolDefinition;
  searchAttachmentTool: ToolDefinition;
  readAttachmentSectionTool: ToolDefinition;
  [key: string]: ToolDefinition;
}

const aiTools: AiToolsRegistry = {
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

    async execute(args) {
      const query = typeof args.query === "string" ? args.query.trim() : "";
      if (!query) {
        throw new Error("query is required");
      }

      const maxResults = Number(args.max_results ?? 5);

      // If Tavily API Key is configured, use Tavily
      if (env.TAVILY_API_KEY && env.TAVILY_API_KEY.trim()) {
        try {
          const response = await fetch("https://api.tavily.com/search", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              api_key: env.TAVILY_API_KEY,
              query,
              search_depth: "advanced",
              max_results: maxResults,
              include_answer: true,
              include_raw_content: false,
            }),
            signal: AbortSignal.timeout(10000),
          });

          if (response.ok) {
            const data = await response.json();
            return {
              answer: data.answer ?? null,
              results: (data.results ?? []).map((item: any) => ({
                title: item.title,
                url: item.url,
                content: item.content,
                score: item.score,
              })),
            };
          }
          logger.warn(`Tavily search returned ${response.status}, falling back to free search.`);
        } catch (err) {
          logger.warn("Tavily search request failed, falling back to free search:", err);
        }
      }

      // Free web search fallback without TAVILY_API_KEY (supports both OpenAI & Gemini)
      const results = await freeWebSearch(query, maxResults);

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
    async execute(args) {
      const attachmentId = typeof args.attachmentId === "string" ? args.attachmentId.trim() : "";
      const query = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
      const maxResults = Math.min(Number(args.max_results ?? 5), 20);

      if (!attachmentId || !query) {
        throw new Error("attachmentId and query are required");
      }

      const attachment = await prisma.messageAttachment.findUnique({
        where: { id: attachmentId },
        select: { id: true, originalName: true, extractedText: true },
      });

      if (!attachment || !attachment.extractedText) {
        return {
          error: "Attachment not found or has no extracted text content",
          results: [],
        };
      }

      const lines = attachment.extractedText.split(/\r?\n/);
      const matches: { lineNumber: number; snippet: string }[] = [];

      for (let i = 0; i < lines.length && matches.length < maxResults; i++) {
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
    async execute(args) {
      const attachmentId = typeof args.attachmentId === "string" ? args.attachmentId.trim() : "";
      const startLine = Math.max(1, Number(args.start_line ?? 1));
      const lineCount = Math.min(Math.max(1, Number(args.line_count ?? 100)), 250);

      if (!attachmentId) {
        throw new Error("attachmentId is required");
      }

      const attachment = await prisma.messageAttachment.findUnique({
        where: { id: attachmentId },
        select: { id: true, originalName: true, extractedText: true },
      });

      if (!attachment || !attachment.extractedText) {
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
