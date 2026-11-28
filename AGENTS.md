# MKK AI Agent — Backend Understanding & Development Guide

This is the single canonical guide for AI agents working in the **MKK AI Agent Backend** repository (`Node.js`, `Express.js v5`, `TypeScript`, `Prisma ORM`, `PostgreSQL`, `Redis`). All rules, directory maps, execution flows, and conventions below apply without exception.

---

## 1. Critical Rules

### 1.1 Environment Variables (`.env.example` Only)
- **ALWAYS maintain `.env.example`**: Whenever an environment variable is added, modified, or read (e.g., in `src/config/env.ts`), document it in `.env.example` with a comment and safe placeholder value.
- **NEVER touch `.env`**: Do not read, print, commit, or update `.env` files. Never place live secrets, passwords, or API keys in `.env.example`.

### 1.2 Ask Clarification on Doubt
- **Never make unilateral assumptions**: If requirements, parameters, or architectural choices are ambiguous, pause and ask the user with clear options before editing code.

### 1.3 No Database Migrations
- **NEVER run database migration commands** (`npm run prisma:migrate`, `npx prisma migrate dev`, `npx prisma migrate deploy`, or raw DDL).
- Agents may edit `prisma/models/*.prisma` and run `npm run prisma:generate` for TypeScript types; applying migrations is strictly left to the user.

### 1.4 No Mutating Git Commands
- **NEVER run mutating git commands** (`git add`, `git commit`, `git push`, `git checkout`, `git reset`, `git rebase`, `git merge`, `git stash`, etc.) without explicit user permission.
- **Read-only git commands only** (`git status`, `git diff`, `git log`, `git branch`). Leave all edits in the working tree for user review.

### 1.5 Strict Repository Isolation
- Backend and frontend are separate, independent repositories. **NEVER** create shared/root docs or agent files outside `backend/`.

---

## 2. Project Structure

```text
backend/
├── prisma/
│   ├── migrations/                     # Committed SQL migrations
│   ├── models/                         # One Prisma model per file (*.prisma)
│   │   ├── agentFields.prisma          # Dynamic input fields for agents
│   │   ├── agents.prisma               # AI agents with isolated system prompts
│   │   ├── conversationMessages.prisma # Message tree (parentId, isError, feedback)
│   │   ├── conversationShare.prisma    # Sharing (RESTRICTED, PUBLIC, SPECIFIC_USER)
│   │   ├── conversationToolCalls.prisma# Tool execution audit logs
│   │   ├── conversations.prisma        # Chat threads (with agentId & agentSubmittedDetails)
│   │   ├── messageAttachments.prisma   # File metadata & extracted text
│   │   ├── models.prisma               # AI models catalog
│   │   ├── providers.prisma            # AI providers (OpenAI, Gemini, Groq) & rolling quotas
│   │   ├── tokenUsage.prisma           # Token consumption per message
│   │   ├── tools.prisma                # Tool categories (e.g., Job Search)
│   │   └── user.prisma                 # Users & roles (USER, ADMIN)
│   ├── schema.prisma                   # Datasource & client generator
│   └── seed.ts                         # Seeds admin user, AI models, and tools
├── src/
│   ├── config/
│   │   ├── app.config.ts               # Central non-sensitive config & publicConfig export
│   │   ├── env.ts                      # Validated environment secrets & ports
│   │   ├── passport.ts                 # Passport.js Google & GitHub OAuth2 strategies
│   │   ├── prisma.ts                   # PrismaClient singleton
│   │   ├── redis.ts                    # ioredis client for stream pub/sub & state
│   │   └── upload.ts                   # Multer disk storage & upload limits
│   ├── controllers/                    # Express handlers (wrapped in asyncHandler)
│   │   ├── agent.controller.ts         # Agent CRUD, status, field types
│   │   ├── auth.controller.ts          # Register, login, logout, verify, password reset
│   │   ├── config.controller.ts        # GET /config public config
│   │   ├── conversation.controller.ts  # Stream chat, retry, stop, SSE, share, feedback
│   │   ├── provider.controller.ts      # Providers, rolling limits, model sync, KPIs
│   │   ├── tool.controller.ts          # Tool CRUD & status
│   │   └── user.controller.ts          # Profile, password change, admin user management
│   ├── middlewares/                    # auth, admin, captcha, error, validate
│   ├── modules/                        # Zod validation schemas (*.schema.ts)
│   ├── routes/                         # Express route definitions
│   ├── services/                       # Business logic & DB orchestration
│   │   ├── ai.service.ts               # Unified OpenAI/Gemini completion & stream engine
│   │   ├── auth.service.ts             # Auth lifecycle, hashing, tokens
│   │   ├── conversation.service.ts     # History, tree branching, sharing, attachments
│   │   ├── provider.service.ts         # Provider CRUD, cascading quotas, analytics
│   │   ├── recaptcha.service.ts        # Google reCAPTCHA v3 verification
│   │   ├── stream.service.ts           # streamPubSubService & streamService lifecycle
│   │   ├── tool.service.ts             # Tool & agent management
│   │   └── user.service.ts             # User queries & profile updates
│   ├── types/                          # All shared TypeScript interfaces & types
│   │   ├── ai.types.ts                 # AI options, tool definitions, search items
│   │   ├── common.types.ts             # Config, geo context, JWT, reCAPTCHA types
│   │   ├── conversation.types.ts       # saveMessage & saveToolExecutions inputs
│   │   ├── file-parser.types.ts        # File parsing & IAiFileParser types
│   │   ├── provider.types.ts           # TokenUsageResult
│   │   ├── stream.types.ts             # StreamChatProps & ExecuteBackgroundStreamParams
│   │   └── token.types.ts              # Token estimation types
│   ├── utils/
│   │   ├── agent-validator.ts          # Dynamic agent field & file validation
│   │   ├── ai-tools.ts                 # Web search (Tavily/Jina/DDG) & attachment tools
│   │   ├── api-error.ts                # Operational ApiError class
│   │   ├── api-response.ts             # Standard sendResponse helper
│   │   ├── cryptoUtils.ts              # AES-256-GCM encryption/decryption
│   │   ├── file-parser.ts              # PDF/DOCX/XLSX/text extraction & Vision OCR
│   │   ├── geo-context.ts              # Timezone & location prompt grounding
│   │   ├── jwt.ts                      # Access/refresh JWT helpers
│   │   ├── logger.ts                   # Winston structured logger
│   │   ├── mail.ts                     # Nodemailer transport & sendMail (HTML + optional plain text)
│   │   ├── redis-store.ts              # Unified redisStore (get, set, del with optional cache fallback)
│   │   ├── request.ts                  # Shared requireUser, parsePositiveIntParam, isAbortLikeError
│   │   └── token-calculator.ts         # Fallback completion token estimator
│   ├── app.ts                          # Express app setup (CORS, Helmet, rate limit, routes)
│   └── server.ts                       # Cluster primary/worker entrypoint & graceful shutdown
├── .agents/
│   └── rules/                          # Repository rule files (ask-clarification, no-env, no-git-actions, no-migrations)
├── .env.example                        # Canonical environment template
├── package.json
└── tsconfig.json
```

---

## 3. Streaming & Execution Workflow

```mermaid
sequenceDiagram
    autonumber
    actor Client as Frontend Client
    participant Ctrl as conversation.controller.ts
    participant SS as stream.service.ts
    participant Redis as Redis Pub/Sub
    participant AI as ai.service.ts
    participant Tool as ai-tools.ts
    participant DB as PostgreSQL (Prisma)

    Client->>Ctrl: POST /conversation/generate-stream (or /retry-stream)
    Ctrl->>SS: prepareStreamChat(...)
    SS->>DB: Validate model/quotas, parse files concurrently, save USER message
    SS->>Redis: initStreamInRedis (status="streaming")
    SS-->>Ctrl: { conversationId, conversationMessage }
    Ctrl-->>Client: HTTP 200 { conversationId, isStreaming: true, messageId }

    par Background AI Execution
        SS->>AI: stream(options, signal)
        opt Tool Call (web_search / attachment)
            AI->>Tool: execute(args, signal)
            Tool-->>AI: Tool result
            AI->>DB: Save TOOL execution record
        end
        AI-->>SS: Stream chunks (onChunk)
        SS->>Redis: appendStreamChunk -> publish { type: "stream", text }
        SS->>DB: Save ASSISTANT message & token usage, finalizeStreamInRedis("done")
    and Live SSE Subscription
        Client->>Ctrl: GET /conversation/stream/:id (EventSource)
        Ctrl->>Redis: Subscribe to stream:pubsub:{id} & replay stream:data:{id}
        Redis-->>Ctrl: Replay + live chunks / end / stopped / error
        Ctrl-->>Client: SSE frames
    end
```

---

## 4. Architecture & Coding Guidelines

### 4.1 TypeScript & Code Organization
- **Centralized Types (`src/types/`)**: Place all shared interfaces and types in `src/types/*.types.ts`—never define reusable interfaces inline in services, controllers, or utilities.
- **DRY Pattern**: Reuse shared helpers (`requireUser`, `parsePositiveIntParam`, `isAbortLikeError` in `src/utils/request.ts`; `isRedisAvailable`, `logPipelineErrors`, `abortLocalStream` in `stream.service.ts`; `buildMaxTokensParam` and `handleExecutionError` in `ai.service.ts`; `loadAttachmentText` in `ai-tools.ts`; `verifySpecificUserAccess` in `conversation.service.ts`).
- **Controllers**: Wrap every handler in `asyncHandler`, validate inputs with Zod schemas in `src/modules/`, throw `ApiError` for operational errors, and respond via `sendResponse`.

### 4.2 User-Friendly Error Handling & Security
- **Sanitized Error Messages**: Never expose raw database, Redis, SDK, stack trace, internal ID, or provider billing details to clients.
  - `formatStreamError` (`stream.service.ts`) and `AiService.errorHandling` (`ai.service.ts`) must map internal failures to simple, user-friendly messages.
- **Authorization & Ownership**:
  - Verify conversation ownership in `stopStream`, `getStreamStatus`, and `getActiveStreams`.
  - Keep `/shared/*` routes behind `authenticate` middleware as mounted in `src/routes/index.ts`.
- **Privacy-Hardened Logging**: Never log full message arrays (system prompts or extracted file text), file paths, user IDs, or API keys. Use `logger.warn` for aborts and `logger.error` for genuine failures.
- **Encryption**: Encrypt provider/user API keys with AES-256 (`cryptoUtils.ts`) before persistence.
- **OTP Emails (`auth.service.ts`, `mail.ts`)**: Keep password-reset OTP emails compatible with Gmail's automatic code extraction (`Your OTP for ... password reset` subject, contiguous `${otp}` digits with no inner whitespace, table-based HTML, and a matching plain-text `text` part).
- **Redis Store, Caching & Rate Limiting (`redis-store.ts`, `app.config.ts`, `app.ts`)**:
  - Centralize Redis keys, cache TTLs (`appConfig.redis`), OAuth scopes (`appConfig.auth.oauthScopes`), Groq exclusions (`appConfig.ai.groqExcludedModels`), and rate-limit settings (`appConfig.security.rateLimit`) in `src/config/app.config.ts`.
  - Use `redisStore.get/set/del` with `{ optional: true }` for non-critical caches (`providersActive`, `providersAdmin`, `userAuth`) and default strict mode for required session/OTP/refresh-token keys.
  - Use `rate-limit-redis` with `passOnStoreError: true` in `app.ts` for cluster-wide rate limiting with graceful fallback.
- **Unified OAuth2 (`passport.ts`, `auth.route.ts`, `auth.controller.ts`)**:
  - Register Google and GitHub (`passport-github2`) strategies using `findOrCreateOAuthUser` (linking by verified email).
  - Route both providers through `GET /auth/:provider` and `GET /auth/:provider/callback` (`oauthCallback`), redirecting errors to `${env.FRONTEND_URL}/auth/login?error=${provider}_failed`.

### 4.3 AI Engine, Tools & File Processing
- **Unified `AiService`**: OpenAI, Google Gemini, and Groq (`https://api.groq.com/openai/v1`) all use the `openai` SDK (`baseUrl` for Gemini/Groq). Always register tools with `type: "function"`. Filter Groq non-chat models in `provider.service.ts` via `appConfig.ai.groqExcludedModels`.
- **Web Search Fallback (`ai-tools.ts`)**: 3-tier fallback: Tavily API → Jina AI (`https://s.jina.ai/{query}`) → DuckDuckGo scraper. Never throw on missing search keys.
- **Multimodal File Parsing (`file-parser.ts`, `ai.service.ts`)**:
  - Extracts PDF, DOCX, XLSX/XLS, Markdown, and plain text/code; scanned PDFs with zero text fall back to `extractJpegImagesFromPdf` + Vision OCR.
  - Large files (>100k chars) provide an outline preview and attach `search_attachment` / `read_attachment_section`.
  - `parseFileWithAi` runs inside retry loops with exponential backoff for 408/429/503 errors.
- **AI Tools & Dynamic Agents**:
  - Tools and agents are defined in `tools.prisma`, `agents.prisma`, and `agentFields.prisma` (1–5 dynamic fields per agent, `appConfig.agent.maxDynamicFields = 5`).
  - Agent `systemPrompt` is injected server-side in `AiService` and **never** exposed in API responses or history.

### 4.4 Streaming, Rollback & Cluster Lifecycle
- **Two-Phase Safe Rollback (`stream.service.ts`)**: Edits/retries soft-delete old descendants (`status: "INACTIVE"`, `deletedAt`) and defer deleting old disk attachments until AI tokens start streaming. Pre-stream aborts restore prior turns and clean up newly uploaded unparsed files.
- **End-to-End `AbortSignal`**: Propagated through `prepareStreamChat` → `file-parser` → `AiService.parseFileWithAi` and `executeBackgroundStream` → `ai-tools` (`AbortSignal.any([signal, timeout])`).
- **Listener Cleanup & Graceful Shutdown**: Always detach `req`/`res` abort listeners in `finally` blocks (`conversation.controller.ts`). On `SIGINT`/`SIGTERM`, `server.ts` closes HTTP servers and disconnects both Prisma and Redis (`redisClient.quit()`).
- **Cluster & Multi-Instance**: `ENABLE_CLUSTER=true` forks workers with self-healing on exit and distributes `STOP_STREAM` via Cluster IPC + Redis Pub/Sub (`streamPubSubService`).

### 4.5 Provider Token Quota Windows
- **Rolling Windows**: Hourly (`maxHourlyTokens`), Daily (`maxDailyTokens`), and Monthly (`maxMonthlyTokens`).
- **Validation (`provider.schema.ts`)**: At least one limit is required; enforces `Hourly <= Daily <= Monthly`, `Daily <= Hourly * 24`, and `Monthly <= Daily * 30` (or `Hourly * 24 * 30` when Daily is omitted).
- **Cascading Fallback (`provider.service.ts`)**: Setting Monthly with empty Daily/Hourly cascades Monthly down to empty windows; setting Daily with empty Hourly cascades Daily to Hourly.

---

## 5. Verification Standard

Before concluding any task, verify TypeScript and the production build:

```bash
export PATH="/home/mkk/.nvm/versions/node/$(ls /home/mkk/.nvm/versions/node 2>/dev/null | tail -n 1)/bin:$PATH"
npx tsc --noEmit && npm run build
```
