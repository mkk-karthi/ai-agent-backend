# Changelog

All notable changes to the **MKK AI Agent Backend** (`ai-agent-backend`) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), generated from the repository's git history.

## [Unreleased]

### Added
- **OpenAPI 3.1 & Swagger UI** (`c16620e`, 2026-11-29):
  - Added modular OpenAPI 3.1 specification under `src/docs/` (`openapi.base.json`, `components/`, `paths/`).
  - Mounted interactive Swagger UI at `GET /api-docs` and raw spec at `GET /api-docs.json`.
  - Added `tests/docs/swagger.test.ts` to validate OpenAPI spec structure.
- **Groq Provider, GitHub OAuth2 & Redis Unified Store** (`61f6f08`, 2026-11-28):
  - Added Groq (`api.groq.com/openai/v1`) provider seed and support via the unified OpenAI SDK client.
  - Added GitHub OAuth2 (`passport-github2`) and unified `/api/auth/:provider` + `/api/auth/:provider/callback` routes.
  - Added `src/utils/redis-store.ts` for Redis-backed OTP/verification sessions, refresh tokens (`refresh_token:{userId}:{hash}`), and auth/provider caching.
  - Added Redis-backed global rate limiting (`rate-limit-redis`).
- **Redis Pub/Sub Streaming, Cluster Mode & Provider Quotas** (`32a10a5`, 59ff859`, 2026-11-28):
  - Added `src/services/stream.service.ts` (`streamService`, `streamPubSubService`, `streamRollbackService`) and `src/config/redis.ts` for resilient SSE streaming across workers.
  - Added Node.js `cluster` primary/worker orchestration and `STOP_STREAM` IPC relay in `src/server.ts` (`ENABLE_CLUSTER`).
  - Added rolling hourly, daily, and monthly token quotas (`maxHourlyTokens`, `maxDailyTokens`, `maxMonthlyTokens`) on `Provider` with `src/utils/token-calculator.ts`.
  - Added `src/utils/request.ts` and `src/types/stream.types.ts`.
- **AI Tools, Dynamic Agents & Public Config** (`3510aa2`, 2026-11-07):
  - Added `Tool`, `Agent`, and `AgentField` Prisma models and CRUD routes/services (`/api/tool`, `/api/agent`).
  - Added `src/config/app.config.ts` and public `GET /api/config` endpoint for client upload/field limits.
  - Added `src/utils/agent-validator.ts` for dynamic field validation and `prisma/seeders/jobSearchTool.seeder.ts` (`npm run seed:tools`).
  - Added user and admin screenshots under `docs/images/`.
- **Multimodal File Attachments, Geo Context & Tool Error Auditing** (`74e15de`, 2026-11-05):
  - Added `MessageAttachment` and `ConversationToolCall` Prisma models.
  - Added `src/config/upload.ts` (Multer) and `src/utils/file-parser.ts` (PDF via `pdfjs-dist` + embedded JPEG extraction, DOCX via `mammoth`, Excel via `xlsx`, Vision OCR fallback via `AiService`).
  - Added `src/utils/geo-context.ts` for timezone/locale/location prompt injection and `isError` auditing on failed messages/tool calls.
- **Google OAuth2 & reCAPTCHA v3** (`1fdc769`, 2026-10-29):
  - Added `src/config/passport.ts` (Google OAuth2 strategy), `src/services/recaptcha.service.ts`, and `src/middlewares/captcha.middleware.ts`.
- **Conversation Sharing** (`ed70daa`, 2026-10-29):
  - Added `ConversationShare` Prisma model (`RESTRICTED`, `PUBLIC`, `SPECIFIC_USER`) and `/api/shared/conversation/messages/:id`.
- **Provider Management, Token Usage Analytics & Web Search** (`e837345`, 2026-10-10):
  - Added `TokenUsage` model, provider/model management & usage analytics endpoints, `src/services/ai.service.ts` (OpenAI + Gemini), and `src/utils/ai-tools.ts` (Tavily, Jina AI, DuckDuckGo web search).
- **Conversations & Core Utilities** (`287013f`, 2026-10-05):
  - Added `Conversation`, `ConversationMessages`, `Provider`, and `Model` Prisma models, Winston daily-rotate logger (`src/utils/logger.ts`), and Nodemailer helper (`src/utils/mail.ts`).
- **Initial Project Bootstrap** (`91c55ec`, 2026-09-28):
  - Initialized Express v5 + TypeScript + Prisma + PostgreSQL + Jest project with `User` model, JWT authentication, and auth test suite (`tests/auth/`).

### Changed
- Updated auth OTP and email verification formatting (`f51864f`, 2026-11-28).
- Consolidated provider token limit Prisma migrations (`59ff859`, 2026-11-28).
- Updated `README.md` with initial architecture screenshots (`6c22388`, 2026-10-12).
- Fixed conversation service edge cases (`6eb9477`, 2026-10-11; `acf98ab`, 2026-10-05).

### Removed
- Removed `refreshToken.prisma` and `session.prisma` in favor of Redis-backed session and token storage (`61f6f08`, 2026-11-28).
- Removed `apiTokens.prisma` and user-managed API token endpoints (`32a10a5`, 2026-11-28).
