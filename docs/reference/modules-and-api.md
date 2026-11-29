# Modules, Data Model & API Reference (Backend)

This reference documents the repository layout, module dependencies, Prisma data model, validation rules, built-in AI tools, error-handling matrix, and `/api/*` endpoints of the **MKK AI Agent Backend**.

---

## 1. Repository Layout

```text
backend/
├── prisma/
│   ├── schema.prisma              # PostgreSQL datasource & partialIndexes preview
│   ├── models/                    # 12 domain-split Prisma schema files
│   ├── migrations/                # SQL migration history
│   ├── seed.ts                    # Default users & AI providers (OpenAI, Gemini, Groq)
│   └── seeders/
│       └── jobSearchTool.seeder.ts # Built-in "Job Search" tool & specialized agents
├── src/
│   ├── server.ts                  # Cluster primary/worker entry point & graceful shutdown
│   ├── app.ts                     # Express v5 app, Helmet, CORS, rate-limit, Swagger, /health
│   ├── config/                    # app.config.ts, env.ts, passport.ts, prisma.ts, redis.ts, upload.ts
│   ├── controllers/               # HTTP request/response handlers (7 controllers)
│   ├── docs/                      # Modular OpenAPI 3.1 JSON specs & Swagger setup
│   ├── middlewares/               # auth, admin, captcha, error, validate
│   ├── modules/                   # Zod request validation schemas
│   ├── routes/                    # Express routers mounted under /api
│   ├── services/                  # Business logic, AI engine, Redis SSE streaming
│   ├── types/                     # Shared TypeScript interfaces
│   └── utils/                     # Crypto, file-parser, ai-tools, agent-validator, redis-store, logger
├── tests/                         # Jest integration & OpenAPI spec tests
├── CHANGELOG.md                   # Git-history changelog
└── README.md                      # Repository entry point
```

---

## 2. Module Dependency Graph

```mermaid
flowchart LR
    Server["server.ts (Cluster)"] --> App["app.ts (Express v5)"]
    App --> Routes["routes/index.ts (/api)"]
    App --> Docs["docs/index.ts (Swagger /api-docs)"]
    Routes --> MW["middlewares/ (auth, admin, captcha, validate)"]
    MW --> Ctrl["controllers/"]
    Ctrl --> Svc["services/"]

    Svc --> AI["ai.service.ts"]
    Svc --> Stream["stream.service.ts"]
    Svc --> AgentVal["utils/agent-validator.ts"]
    AI --> Tools["utils/ai-tools.ts"]
    Stream --> Parser["utils/file-parser.ts"]
    Stream --> Redis["config/redis.ts & utils/redis-store.ts"]
    Svc --> Prisma["config/prisma.ts (PostgreSQL)"]
    Svc --> Crypto["utils/cryptoUtils.ts (AES-256-GCM)"]
```

---

## 3. Feature & Module Breakdown

| Feature                | Key Files                                                                                                      | Description                                                                                                                                                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Auth & OAuth2**      | `auth.controller.ts`, `auth.service.ts`, `config/passport.ts`, `utils/jwt.ts`, `utils/redis-store.ts`          | Email/password signup & login, OTP email verification & password reset, JWT access (`360m`) + Redis-backed refresh token (`7d`), Google & GitHub OAuth2, reCAPTCHA v3.                                             |
| **Streaming Chat**     | `conversation.controller.ts`, `conversation.service.ts`, `stream.service.ts`                                   | Multi-turn conversations, Redis Pub/Sub SSE streaming, mid-stream replay, background stream status, cluster-wide stop signal, non-destructive edit/retry, pinning (max 5), and feedback (`HELPFUL` / `UNHELPFUL`). |
| **AI & Web Search**    | `ai.service.ts`, `utils/ai-tools.ts`, `utils/geo-context.ts`, `utils/token-calculator.ts`                      | Unified `openai` SDK client for OpenAI, Gemini, and Groq; up to 10 tool-calling rounds; Tavily → Jina AI → DuckDuckGo fallback; rolling hourly/daily/monthly token quotas.                                         |
| **File Parsing & OCR** | `config/upload.ts`, `utils/file-parser.ts`                                                                     | Multer uploads (max 5 MB, 1 file per chat turn); parses PDF (`pdfjs-dist` + embedded JPEG extraction), DOCX (`mammoth`), Excel (`xlsx`), text/code, and images via AI Vision OCR.                                  |
| **Tools & Agents**     | `tool.controller.ts`, `agent.controller.ts`, `tool.service.ts`, `agent.service.ts`, `utils/agent-validator.ts` | Admin-managed tool categories & agents with isolated `systemPrompt`, `temperature`, `maxTokens`, thumbnail uploads, and up to 5 dynamic `AgentField` inputs.                                                       |
| **Sharing**            | `conversation.controller.ts`, `conversation.service.ts`                                                        | `RESTRICTED`, `PUBLIC`, and `SPECIFIC_USER` sharing via `/api/shared/conversation/messages/:id`.                                                                                                                   |
| **Admin & Analytics**  | `provider.controller.ts`, `user.controller.ts`, `provider.service.ts`, `user.service.ts`                       | Provider CRUD, model sync, encrypted API keys, token quota management, token/model/provider usage analytics, and user management.                                                                                  |
| **App Config & Docs**  | `config.controller.ts`, `config/app.config.ts`, `docs/index.ts`                                                | Public `GET /api/config` endpoint and OpenAPI 3.1 Swagger UI at `/api-docs`.                                                                                                                                       |

---

## 4. Validation & Limit Rules

### Tool & Agent Zod Schemas (`src/modules/tool.schema.ts`, `src/modules/agent.schema.ts`)

- **Tool (`createToolSchema` / `updateToolSchema`)**: `name` (`1–120` chars, trimmed, case-insensitive unique), `status` (`ACTIVE` | `INACTIVE`).
- **Agent (`createAgentSchema` / `updateAgentSchema`)**: `name` (`1–120` chars), `description` (optional, max `2000`), `systemPrompt` (required, min `1`), `temperature` (`0.1–1.0`, default `0.7`), `maxTokens` (`4096–32768` on create, `1–32768` on update, default `4096`), `toolId` (positive int), `inputFields` (`1–5` fields, case-insensitive unique `key`).
- **AgentField (`agentFieldSchema`)**: `key` (`1–150` chars, `/^[a-zA-Z0-9_]+$/`), `label` (`1–150` chars), `type` (`SMALL_TEXT | LONG_TEXT | DOCUMENT | IMAGE | FILE | SELECT`), `isRequired`, `maxFile` (`>= 1`), `selectOptions` (required non-empty unique options when `SELECT`).

### Dynamic Submission & File Upload Limits (`src/utils/agent-validator.ts`, `src/config/upload.ts`)

- **Multer Chat Upload (`upload`)**: Max `5 MB` (`5 * 1024 * 1024`), max `1` file, checks both MIME type and extension (`DOC`, `IMAGE`, `OTHER`).
- **Multer Agent Thumbnail (`agentUpload`)**: `IMAGE` only (`.png`, `.jpg`, `.jpeg`, `.webp`), saved under `uploads/admin/agent/`.
- **Image Safety (`validateImageSafety`)**: Minimum `12` bytes, valid PNG/JPEG/WEBP magic bytes, max dimension `16384px`, max `33,000,000` pixels.
- **Agent Submission (`validateAgentSubmission`)**: Verifies active `Agent` & `Tool`, required fields, `SELECT` option membership, and dual-key file matching (`file.fieldname` / `file.originalname`) against field-type extension allowlists.

---

## 5. AI Quotas, Tools & Error-Handling Matrix (`src/services/ai.service.ts`)

### Provider Rolling Token Quotas (`checkProviderTokenLimits`)

Bypassed for `ADMIN` users; for `USER` role, checks `TokenUsage` sums over **1h** (`maxHourlyTokens`), **24h** (`maxDailyTokens`), and **30d** (`maxMonthlyTokens`) — throws `400` if remaining tokens `< 4096`.

### AI Retry & Error Mapping (`handleExecutionError`, `maxRetries = 3`, `BASE_DELAY_MS = 1000`)

| Condition / HTTP Status        | Behavior                                                    | Final Error Code / Status                                                               |
| ------------------------------ | ----------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `408` / Timeout                | Retries immediately up to `3` attempts                      | `408` `TIMEOUT`                                                                         |
| `429` (Quota/Billing)          | Fails immediately (no retry)                                | `429` `QUOTA_EXCEEDED`                                                                  |
| `429` (Rate Limit)             | Exponential backoff (`2^attempt * 2000ms` or `Retry-After`) | `400` `RATE_LIMIT`                                                                      |
| `500` / `502` / `503` / `504`  | Exponential backoff (`delayMs` doubled per attempt)         | `400` `SERVER_OVERLOAD`                                                                 |
| Network / `APIConnectionError` | Exponential backoff (`delayMs` doubled per attempt)         | `400` `NETWORK_ERROR`                                                                   |
| `401` / `403`                  | Fails immediately                                           | `503` `AUTHENTICATION` / `PERMISSION_DENIED`                                            |
| `404` / `400`                  | Fails immediately                                           | `400` `MODEL_NOT_FOUND` / `CONTEXT_LIMIT` / `FEATURE_NOT_SUPPORTED` / `INVALID_REQUEST` |
| Tool loop `> 10` rounds        | Records `isError: true` & throws                            | `400` `TOOL_ERROR`                                                                      |

---

## 6. Prisma Data Model (`prisma/models/`)

12 domain-split files compose the PostgreSQL schema:

- **`User`** (`users`): UUID `id`, `email`, nullable `password`, `role` (`ADMIN=1`, `USER=2`), `authProvider` (`LOCAL`, `GOOGLE`, `GITHUB`), `status` (`ACTIVE`, `INACTIVE`).
- **`Provider`** (`providers`) & **`Model`** (`models`): Provider `baseUrl`, encrypted `token`, `visionModel`, rolling `maxHourlyTokens` / `maxDailyTokens` / `maxMonthlyTokens`, and child `Model` records (`TEXT`, `IMAGE`, `VIDEO`, `AUDIO`).
- **`Tool`** (`tools`), **`Agent`** (`agents`), & **`AgentField`** (`agent_fields`): Tool categories, specialized agents (`systemPrompt`, `temperature`, `maxTokens`), and dynamic field definitions.
- **`Conversation`** (`conversations`) & **`ConversationMessages`** (`conversation_messages`): Tree-structured messages via `parentId`, `AiRole` (`SYSTEM`, `ASSISTANT`, `USER`, `TOOL`), `ConversationStatus` (`ACTIVE`, `INACTIVE`, `DRAFT`), `FeedbackType` (`HELPFUL`, `UNHELPFUL`), `isError`, and partial indexes on `status = 'ACTIVE'`.
- **`MessageAttachment`** (`message_attachments`) & **`ConversationToolCall`** (`conversation_tool_calls`): Uploaded file metadata + `extractedText`, and audited tool call request/response payloads (`isError`).
- **`ConversationShare`** (`conversation_share`): `RESTRICTED`, `PUBLIC`, `SPECIFIC_USER` (`userMails` array).
- **`TokenUsage`** (`token_usage`): Per-message `promptTokens`, `outputTokens`, `totalTokens`.

---

## 7. API Endpoints Summary

Full interactive schemas and request/response examples are available at **`GET /api-docs`** (and `GET /api-docs.json`). All API routes below are mounted under **`/api`** unless noted otherwise.

### System & Docs (Root / Public)

- `GET /health` — PostgreSQL & Redis connectivity check
- `GET /api-docs` & `GET /api-docs.json` — Interactive Swagger UI & raw OpenAPI 3.1 spec
- `GET /api/test` — Smoke test endpoint
- `GET /api/config` — Public upload limits, allowed file types, and agent field limits

### Authentication (`/api/auth`)

- `POST /api/auth/register`, `POST /api/auth/login` (reCAPTCHA v3)
- `POST /api/auth/logout`, `POST /api/auth/token`, `GET /api/auth/user`
- `POST /api/auth/verify-mail/:token`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`
- `GET /api/auth/:provider` & `GET /api/auth/:provider/callback` — OAuth2 (`google`, `github`)

### Conversations & Streaming (`/api/conversation` & `/api/shared`)

- `POST /api/conversation/create` — Create conversation (optional `agentId` + `agentSubmittedDetails`)
- `POST /api/conversation/generate-stream` — Persist user turn & start background AI stream (`FormData`)
- `POST /api/conversation/retry-stream` — Roll back branch & re-stream response
- `POST /api/conversation/stop-stream` — Abort active stream across worker/cluster
- `GET /api/conversation/active-streams` — List user's currently active stream IDs
- `GET /api/conversation/stream/:id` — Subscribe to SSE stream (`?token=` supported for `EventSource`)
- `GET /api/conversation/stream/:id/status` — Poll stream status (`streaming` / `completed` / `stopped`)
- `GET /api/conversation/` — List user conversations (paginated/searchable)
- `GET /api/conversation/:id` / `PUT /api/conversation/:id` / `DELETE /api/conversation/:id`
- `GET /api/conversation/messages/:id` — Paginated message history
- `PATCH /api/conversation/message/:id/feedback` — Set `HELPFUL` / `UNHELPFUL` / `null`
- `GET /api/conversation/attachment/:id` — Stream or download (`?download=true`) attachment
- `GET /api/conversation/pin` & `PUT /api/conversation/pin/:id` — List or toggle pinned chats (max 5)
- `GET /api/conversation/share/options` & `PUT /api/conversation/share/:id` — Manage sharing
- `GET /api/shared/conversation/messages/:id` — Public/shared conversation reader

### Tools & Agents (`/api/tool`, `/api/agent`)

- `GET /api/tool/` & `GET /api/tool/:id` — List/get tools (Authenticated)
- `POST /api/tool/`, `PUT /api/tool/:id`, `PATCH /api/tool/:id`, `DELETE /api/tool/:id` — Admin only
- `GET /api/agent/`, `GET /api/agent/field-types`, `GET /api/agent/:id` — List/get agents & field types (Authenticated)
- `POST /api/agent/`, `PUT /api/agent/:id`, `PATCH /api/agent/:id`, `DELETE /api/agent/:id` — Admin only (supports thumbnail upload)

### Providers & Users (`/api/provider`, `/api/user`)

- `GET /api/provider/limits` & `GET /api/provider/` — Provider limits & active providers
- `GET /api/provider/usage`, `GET /api/provider/usage/tokens`, `GET /api/provider/usage/models`, `GET /api/provider/usage/providers`, `GET /api/provider/usage/providers/all` — Token & usage analytics
- `PATCH /api/provider/status/:id`, `POST /api/provider/sync-model/:id`, `PUT /api/provider/:id` — Admin provider management
- `GET /api/user/:id` (Admin), `POST /api/user/` (Admin list/create), `PUT /api/user/` (Self update), `POST /api/user/change-password`, `PUT /api/user/:id` (Admin), `PATCH /api/user/status/:id` (Admin)
