# Architecture & Mental Models (Backend)

This document explains the **mental models** and **"why" behind key architectural decisions** in the MKK AI Agent Backend, along with end-to-end flows for **Tools & Dynamic Agents**, **SSE Streaming**, **File Parsing**, **AI Tool Looping**, and **Error Handling**. For the client-side counterpart, see [Frontend Architecture & Mental Models](../../../frontend/docs/explanation/architecture-and-mental-models.md).

---

## 1. High-Level Mental Model

Think of the backend as **four collaborating layers** over PostgreSQL and Redis:

1. **Express v5 HTTP & Security Shell (`src/app.ts`, `src/middlewares/`)**: Validates every request with Zod (`validate.middleware.ts`), enforces Redis-backed rate limits (`60 req / 60s`), verifies JWTs with a 5-minute Redis user cache (`auth.middleware.ts`), and cleans up Multer temp files automatically on any error (`error.middleware.ts`).
2. **Domain Services (`src/services/`)**: Pure business logic for auth, users, providers, tools, agents, and conversations. Controllers stay thin and delegate here.
3. **Resilient Streaming Engine (`src/services/stream.service.ts`)**: Decouples _initiating_ an AI generation from _observing_ its SSE stream, using Redis keys + Redis Pub/Sub + Node.js Cluster IPC so streams survive page reloads and multi-worker setups.
4. **Unified AI & Tool Loop (`src/services/ai.service.ts`, `src/utils/ai-tools.ts`, `src/utils/file-parser.ts`)**: Uses the official `openai` SDK as a single client abstraction for OpenAI, Google Gemini, and Groq, running up to `10` autonomous tool-calling rounds per turn.

---

## 2. Key Architectural Decisions ("The Why")

### Why One `openai` SDK for OpenAI, Gemini, and Groq?

Both Google Gemini (`/v1beta/openai/`) and Groq (`/openai/v1`) expose OpenAI-compatible chat completions endpoints. By standardizing on `openai` (`src/services/ai.service.ts`), the backend gets **one** streaming parser, **one** tool-calling loop (`maxToolLoopTimes: 10`), **one** retry/backoff mechanism, and **one** token-usage accounting path. Provider differences are reduced to `baseUrl`, `headers`, and encrypted `token` rows in PostgreSQL.

### Why Redis Pub/Sub + Async Execution Instead of BullMQ for Streaming?

Chat completions require **sub-second token-by-token delivery** to an open SSE connection, plus instant cancellation (`POST /api/conversation/stop-stream`) and mid-stream replay on browser refresh.

- When `POST /api/conversation/generate-stream` arrives, `streamService.prepareStreamChat` persists the user turn, initializes `stream:status:{convId}` and `stream:data:{convId}` in Redis, and immediately returns `{ conversationId, isStreaming: true, messageId }`.
- The worker executes `executeBackgroundStream` asynchronously while publishing chunks to `stream:pubsub:{convId}` and appending to Redis via sequential `streamAppendQueues` (preventing out-of-order chunk writes).
- If `ENABLE_CLUSTER="true"` (`src/server.ts`), a stop request hitting Worker B broadcasts `STOP_STREAM` over Redis (`stream:stop:broadcast`) and Cluster IPC to abort the `AbortController` on Worker A.

### Why Store Sessions & Refresh Tokens in Redis Instead of PostgreSQL?

Earlier iterations stored refresh tokens and sessions in Prisma (`refreshToken.prisma`, `session.prisma`), which added database write overhead to every token rotation and auth check. Moving them to Redis (`src/utils/redis-store.ts`) gives:

- Automatic TTL expiration (`7d` for `refresh_token:{userId}:{hash}`, `120m` for email verification, `5m` for password reset).
- Fast 300s auth caching (`cache:user:{userId}`) without hitting PostgreSQL on every SSE/API call.

### Why AES-256-GCM Encryption for Provider API Keys?

Admin-configured provider keys (`Provider.token`) are stored in PostgreSQL encrypted with AES-256-GCM (`src/utils/cryptoUtils.ts`) using `ENCRYPTION_KEY`. Even if database backups or read-only replicas are exposed, raw provider keys cannot be recovered without the environment secret.

### Why Non-Destructive Branching (`status = INACTIVE`)?

When a user edits or retries an earlier message, `streamRollbackService` marks the superseded turns as `INACTIVE` rather than hard-deleting them, and defers attachment file cleanup. This preserves auditability, token usage history (`TokenUsage`), and prevents broken foreign keys while keeping active conversation queries fast via PostgreSQL **partial indexes** (`WHERE status = 'ACTIVE'`).

---

## 3. Tools & Dynamic Agents Flow (CRUD + Conversation Integration)

### A. Admin CRUD Lifecycle (`tool.service.ts`, `agent.service.ts`)

- **Tools**: Categories (`Tool`) enforce case-insensitive unique names (`deletedAt: null`). Deleting a tool runs a `prisma.$transaction` that soft-deletes (`deletedAt`, `status: INACTIVE`) all child `Agent` rows first, then the `Tool`.
- **Agents**: Each `Agent` belongs to a `Tool` and defines an isolated `systemPrompt`, `temperature` (`0.1–1.0`, default `0.7`), `maxTokens` (`4096–32768`, default `4096`), optional thumbnail (`agentUpload` → `uploads/admin/agent/<uuid><ext>`), and `1–5` dynamic `AgentField`s (`SMALL_TEXT`, `LONG_TEXT`, `DOCUMENT`, `IMAGE`, `FILE`, `SELECT`).
- **Role-Based Projection**: `systemPrompt`, `temperature`, and `maxTokens` are only returned when `isAdmin === true`; end users only see active agents under active tools.
- **Field Sync on Update**: Updating an agent's `inputFields` inside `prisma.$transaction` deletes removed field IDs, updates existing matching IDs, creates new ones, and cleans up replaced/removed thumbnail files post-commit (or cleans up the newly uploaded file on rollback).

### B. Dynamic Agent Execution Flow (Frontend ↔ Backend)

When a user launches an agent from the UI, execution happens in **two coordinated steps** across the repos:

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Dialog as FE: AgentExecutionDialog
    participant Chat as FE: Conversation.tsx
    participant ConvAPI as BE: /api/conversation/create
    participant Validator as BE: validateAgentSubmission
    participant StreamAPI as BE: /api/conversation/generate-stream
    participant AI as BE: AiService.buildMessages

    User->>Dialog: Open agent -> GET /api/agent/:id
    User->>Dialog: Fill dynamic fields + select files -> Submit
    Dialog->>ConvAPI: POST /api/conversation/create (JSON: modelId, prompt, agentId, agentSubmittedDetails)
    ConvAPI->>Validator: Validate active agent/tool, required fields, SELECT options & file extensions
    Validator-->>ConvAPI: Validated
    ConvAPI-->>Dialog: 200 OK { id: conversationId, name }
    Dialog->>Chat: navigate("/:convId", { state: { autoStream: { prompt, modelId, files } } })
    Chat->>StreamAPI: POST /api/conversation/generate-stream (FormData with files[])
    StreamAPI->>StreamAPI: prepareStreamChat loads active Agent (systemPrompt, temperature, maxTokens)
    StreamAPI->>AI: Inject agentSystemPrompt FIRST, then geo/attachment systemPrompt, then history
```

1. **Creation & Validation (`createConversation`)**: `validateAgentSubmission` (`src/utils/agent-validator.ts`) verifies the agent and parent tool are `ACTIVE`, enforces required fields, validates `SELECT` values against `selectOptions`, and supports **dual-key file matching** (`file.fieldname` and `file.originalname`) against extension allowlists. Auto-generates a title (`"<Agent Name> — <First Field Value>"`, max 60 chars) if `name` is omitted.
2. **Completion Injection (`prepareStreamChat` → `AiService.buildMessages`)**: Loads the conversation's active `agent` and passes `agentSystemPrompt`, `temperature`, and `maxTokens` into `AiService.stream`. `buildMessages` places `agentSystemPrompt` as the **first** `system` message, followed by the geo/attachment `systemPrompt` and active conversation history.

---

## 4. Streaming Flow, Rollback & Error Handling (`stream.service.ts`)

```mermaid
sequenceDiagram
    autonumber
    participant FE as Frontend (React + SSE)
    participant Ctrl as conversation.controller
    participant Stream as streamService & streamPubSubService
    participant DB as PostgreSQL (Prisma)
    participant Redis as Redis (Keys + Pub/Sub)

    FE->>Ctrl: POST /api/conversation/generate-stream (or retry-stream)
    Ctrl->>Stream: prepareStreamChat()
    Note over Stream: 1. Register AbortController in activeStreams<br/>2. If edit/retry: soft-delete descendants (rollback stack)<br/>3. Init AiService (check model & rolling quotas)<br/>4. parseFilesConcurrently (max 3) & save USER turn
    Stream->>Redis: SET stream:status:{id}="streaming" (EX 3600), SET stream:data:{id}=""
    Stream-->>Ctrl: { conversationId, isStreaming: true, messageId }
    Ctrl-->>FE: 200 OK
    Stream->>Stream: Fire executeBackgroundStream() async

    FE->>Ctrl: GET /api/conversation/stream/:id (EventSource)
    Ctrl->>Redis: SUBSCRIBE stream:pubsub:{id} (before reading state)
    Ctrl->>Redis: GET stream:data:{id} -> send "replay" if non-empty
    loop Chunks & Tools
        Stream->>Redis: Sequential APPEND stream:data:{id} + PUBLISH stream:pubsub:{id}
        Redis-->>Ctrl: stream frame
        Ctrl-->>FE: SSE data: {"type":"stream","text":"..."}
    end

    alt Completed
        Stream->>DB: Save ASSISTANT message + TokenUsage
        Stream->>Redis: SET status="end" (EX 600) & PUBLISH {"type":"end"}
    else Stopped (User / Cluster IPC)
        FE->>Ctrl: POST /api/conversation/stop-stream
        Ctrl->>Stream: abortLocalStream + IPC STOP_STREAM + PUBLISH stream:stop:broadcast
        Stream->>DB: Save partial ASSISTANT (estimated tokens) or logAIError (isError: true)
        Stream->>Redis: SET status="stopped" (EX 600) & PUBLISH {"type":"stopped"}
    else Stream Error
        Stream->>DB: recordAiError (isError: true, status: ACTIVE)
        Stream->>Redis: SET status="error" & PUBLISH {"type":"error","text":"{status,message}"}
    end
```

- **Pre-Stream Rollback (`streamRollbackService`)**: Uses a LIFO compensation stack during `prepareStreamChat` so if file parsing, quota checks, or DB writes fail before streaming begins, newly uploaded files are unlinked, new user messages are soft-deleted, and any `INACTIVE` branch messages from an edit/retry are restored.
- **Sequential Ordering**: `streamAppendQueues` chains Redis `APPEND` + `PUBLISH` operations per conversation so chunks never arrive out of order.

---

## 5. File Parsing Pipeline (`src/utils/file-parser.ts`)

`parseFilesConcurrently` processes uploaded chat files in a worker pool (`maxConcurrency: 3`), honoring `AbortSignal` so cancelled streams halt parsing immediately:

1. **PDF (`.pdf`)**: Extracts text page-by-page via `pdfjs-dist`. If extracted text is empty (e.g., scanned PDF), `extractJpegImagesFromPdf` scans for embedded JPEG streams (`0xFF 0xD8 0xFF` → `0xFF 0xD9`, > 5 KB) and routes up to 10 pages to `AiService.parseFileWithAi` (Vision OCR).
2. **DOCX (`.docx`)**: Extracts raw text via `mammoth.extractRawText`.
3. **Excel (`.xlsx`, `.xls`)**: Converts each worksheet to CSV via `xlsx` (`--- Sheet: <name> ---`).
4. **Text & Code**: Direct UTF-8 read for `text/*`, JSON, XML, JS/TS, Python, SQL, Shell, Markdown, and CSV.
5. **Images (`.png`, `.jpg`, `.jpeg`, `.webp`)**: `validateImageSafety` verifies magic bytes, minimum size (12 bytes), and dimensions (`<= 16384px`, `<= 33M pixels`) before sending to `AiService.parseFileWithAi` using `provider.visionModel || modelKey`.
6. **Sanitization & Graceful Fallback**: `sanitizeText` strips control characters, `<script>`/`<iframe>` tags, and caps output at `104,857,600` chars. Unparseable files (e.g., legacy `.doc`) fall back to `AiService.parseFileWithAi` (or `[Attached file: <name>]` if AI parsing fails), while `AbortError` always propagates.
7. **Large Attachment Strategy**: Extracted text `<= 100,000` chars is injected directly into the system prompt; larger files (`> 100,000` chars) inject an outline + `attachmentId` and unlock `search_attachment` / `read_attachment_section` tools.

---

## 6. AI Tool-Calling Loop, All Tools & Error Handling (`ai.service.ts`, `ai-tools.ts`)

```mermaid
flowchart TD
    Init["AiService.init(): decrypt key + checkProviderTokenLimits (Hourly/Daily/Monthly)"] --> Loop["Outer Tool Loop (round 0..9, max 10)"]
    Loop --> Retry["Inner Retry Loop (attempt 1..3, exponential backoff)"]
    Retry --> CallAI["OpenAI SDK stream() / create()"]
    CallAI -- "Provider Error" --> ErrHandle{"handleExecutionError"}
    ErrHandle -- "408 / 429 rate-limit / 5xx / network" --> Backoff["Sleep backoff & retry"]
    Backoff --> Retry
    ErrHandle -- "401/403/404/400/429 quota/exhausted" --> RecordErr["recordAiError (isError: true) + throw ApiError"]
    CallAI -- "tool_calls.length == 0" --> Done["Return content + usage + messages"]
    CallAI -- "tool_calls.length > 0" --> ExecTools["Execute tools + save ConversationToolCall (isError tracked)"]
    ExecTools --> Loop
    Loop -- "10 rounds exceeded" --> MaxTools["recordAiError + throw 400 TOOL_ERROR"]
```

### All Built-In Tools (`src/utils/ai-tools.ts`)

| Tool Name                 | When Enabled                          | Parameters                                                              | Execution & Fallback                                                                                                  |
| ------------------------- | ------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `web_search`              | `tools.webSearch` is true             | `query` (string), `max_results?` (1–20, default 5)                      | **Tavily** (`POST api.tavily.com/search`, 10s) → **Jina AI** (`GET s.jina.ai`, 8s) → **DuckDuckGo** HTML scrape (8s). |
| `search_attachment`       | `hasLargeAttachment` (`> 100k` chars) | `attachmentId`, `query`, `max_results?` (1–20, default 5)               | Case-insensitive line search on `MessageAttachment.extractedText`, returning 5-line context windows.                  |
| `read_attachment_section` | `hasLargeAttachment` (`> 100k` chars) | `attachmentId`, `start_line` (>= 1), `line_count?` (1–250, default 100) | Reads 1-based line slices (`[L{n}]`) from `MessageAttachment.extractedText`.                                          |

_(Internal file-parsing calls also audit `ConversationToolCall` rows under `toolType` `"image_vision_ocr"` or `"document_ai_parser"` with `status: "DRAFT"`.)_
