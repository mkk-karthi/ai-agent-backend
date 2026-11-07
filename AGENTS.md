# Backend Development Rules & Agent Guidelines

Welcome to the **MKK AI Agent - Backend** repository. This service provides the high-performance TypeScript API (Express.js v5, Prisma ORM, PostgreSQL) for the MKK AI Agent platform.

All AI agents working within this repository **MUST** follow these core guidelines without exception.

---

## ⛔ CRITICAL SECURITY RULE: Environment Isolation (.env)

> [!CAUTION]
> **NEVER read, inspect, search, or write `.env` files.**
> 
> - Under **no circumstances** should agent tools (`view_file`, `replace_file_content`, `multi_replace_file_content`, `write_to_file`, `grep_search`, `run_command` with `cat`/`head`/`tail`/`grep`, etc.) be used to access or modify `.env` files containing live secrets, keys, or credentials.
> - **Always** inspect and modify `.env.example` as the canonical template when documenting, adding, or updating environment variables.
> - When guiding users on setup, direct them to copy `.env.example` to `.env` and populate their secrets manually.

---

## ❓ ALWAYS ASK CLARIFICATION ON DOUBT (NO ASSUMPTIONS)

> [!IMPORTANT]
> **If in doubt, ALWAYS ask the user directly — NEVER make assumptions or unilateral decisions.**
> 
> - If requirements, parameters, or design choices are ambiguous, do not guess or decide by yourself.
> - Pause and prompt the user with clear questions or options before proceeding.

---

## 🛑 DO NOT RUN DATABASE MIGRATIONS

> [!CAUTION]
> **NEVER run database migration commands.**
> 
> - Under **no circumstances** should agent tools execute `npm run prisma:migrate`, `npx prisma migrate dev`, `npx prisma migrate deploy`, or equivalent direct database DDL executions.
> - Agents may update Prisma schema models in `prisma/models/*.prisma` and run `npm run prisma:generate` for TypeScript types, but applying migrations to the database must strictly be left to the user.

---

## 🚫 NO GIT WRITE ACTIONS (DO NOT RUN GIT ADD, COMMIT, PUSH)

> [!CAUTION]
> **NEVER stage, commit, or push git changes without explicit user permission.**
> 
> - Under **no circumstances** should agent tools run `git add`, `git commit`, `git push`, `git checkout`, `git reset`, `git rebase`, `git merge`, or any other mutating git command unless the user explicitly requests it.
> - **Read-only git commands only**: Commands such as `git status`, `git diff`, and `git log` are permitted for reviewing and inspecting changes.
> - Always leave staging (`git add`), committing, and pushing entirely to the user.

---

## 📁 Repository Structure

```text
backend/
├── prisma/                        # Modular Prisma ORM definitions
│   ├── migrations/                # Database migrations
│   ├── models/                    # 1 schema model per file (*.prisma, includes messageAttachments, conversationToolCalls)
│   ├── schema.prisma              # Datasource & client generator
│   └── seed.ts                    # Admin user & default models seed
├── src/
│   ├── config/                    # env.ts, prisma.ts, passport.ts, upload.ts
│   ├── controllers/               # Express request handlers (wrapped in asyncHandler)
│   ├── middlewares/               # auth, admin, captcha, error, validate middlewares
│   ├── modules/                   # Zod request validation schemas
│   ├── routes/                    # Express route definitions
│   ├── services/                  # Business logic (ai, auth, conversation, provider, recaptcha, user)
│   ├── types/                     # TypeScript type definitions
│   ├── utils/                     # ai-tools, cryptoUtils, file-parser, jwt, logger, mail, password
│   ├── app.ts                     # Express app & pipeline
│   └── server.ts                  # Server entrypoint
├── .agents/
│   ├── rules/                     # no-env.md, ask-clarification.md, no-migrations.md
│   └── skills/ai-agent-backend/   # Backend architecture skill
├── .env.example                   # Canonical environment template
├── package.json                   # Dependencies and scripts
└── tsconfig.json                  # TypeScript compiler options
```

---

## 🛠️ Architecture Conventions & Rules

1. **AI Engine & Tools (`src/services/ai.service.ts`)**:
   - Unified `openai` SDK client for both OpenAI and Google Gemini (`https://generativelanguage.googleapis.com/v1beta/openai/`).
   - Tools must always use `type: "function"` with schema `{ name, description, parameters }`. Never pass raw string types like `"web_search"`.
   - Autonomous web search (`src/utils/ai-tools.ts`) implements a 3-tier resilient fallback: Tavily API $\rightarrow$ Jina AI (`https://s.jina.ai/{query}`) $\rightarrow$ DuckDuckGo scraper. Never throw on missing keys.
2. **Document & Image Processing (`src/utils/file-parser.ts`, `src/utils/ai-tools.ts`, `src/services/ai.service.ts`)**:
   - `extractFileContent` extracts and sanitizes text from PDF, DOCX, and plain text/code files with filename deduplication.
   - Large files (>100k characters) receive an outline preview with attachment tools (`search_attachment`, `read_attachment_section`) injected for deep retrieval.
   - Secure vision OCR for images: verifies magic bytes (PNG, JPEG, WEBP), limits dimensions (max 16k x 16k), and scans for script payloads. OCR execution is managed in `AiService.parseImageWithVision()` using `Provider.visionModel`.
   - Tool calls (search, OCR, titles) and failures are audited in `conversationToolCalls` (`toolType`, `toolRequest`, `toolResponse`, `isError`).
   - Failed AI turns are recorded with `isError: true` on `conversationMessages` and excluded from history retrieval.
   - Newly uploaded files on disk are pruned if errors occur prior to streaming start. Editing any message recursively deletes all descendant message turns.
3. **Conversation Sharing**:
   - `ConversationShareType` supports `RESTRICTED` (default, private), `PUBLIC`, and `SPECIFIC_USER`.
   - Public read endpoints (`/shared/conversation/*`) are whitelisted in `auth.middleware.ts` without returning 401.
4. **Authentication & Security**:
   - Google OAuth2 uses Passport.js stateless JWT token flow. Callback sets HttpOnly refresh cookie and redirects to `/auth/google/callback?token=${accessToken}` without leaking personal data in query parameters.
   - Accounts created via Google OAuth can dynamically set a password via "Create Password" flow (omitting `oldPassword`).
   - Google reCAPTCHA v3 (`verifyCaptcha` middleware) protects `/auth/login`, `/auth/register`, `/auth/forgot-password`, and `/auth/reset-password`.
   - User-supplied API keys must be encrypted with AES-256 (`cryptoUtils.ts`) before saving.
5. **Controllers & Errors**:
   - Every controller handler must be wrapped in `asyncHandler`.
   - Use `ApiError` for throwing operational errors and `ApiResponse` for standard responses.
   - Validate incoming payloads with Zod schemas in `src/modules/`.
6. **Strict Repository Isolation**:
   - Backend and frontend are separate, independent repositories. NEVER create common/root README files or agent files outside `backend/`.
7. **Centralized Application Configuration**:
   - Non-sensitive application configuration lives in `src/config/app.config.ts`. The `.env` file and `src/config/env.ts` are strictly reserved for sensitive secrets, credentials, API keys, and ports.
   - `GET /config` is a public (whitelisted) endpoint exposing `publicConfig` (`appName`, `upload`, `agent`) for dynamic frontend hydration.
8. **AI Agent Tools**:
   - Tools and Agents are defined in `tools.prisma`, `agents.prisma`, and `agentFields.prisma`. Minimum 1 and maximum 5 dynamic input fields are permitted per agent (`appConfig.agent.maxDynamicFields = 5`).
   - `GET /tool` returns lightweight metadata; detailed fields and system prompt are fetched on demand via `GET /agent/:id`.
   - Dynamic field types are derived directly from Prisma `@prisma/client` DB enum `AgentFieldType`. Duplicate field keys are strictly disallowed.
   - Agent updates use ID-based diffing/upserting to update existing fields without deleting and recreating all fields.
   - Agent thumbnails are served publicly via `/uploads/agent` with `Cross-Origin-Resource-Policy: cross-origin`. Dynamic file uploads enforce a 5MB limit. Thumbnail removal is supported upon update.
   - Agent `systemPrompt` is prepended internally as raw system context in `AiService` (no template tags) and must **NEVER** be exposed in client responses or conversation history.

---

## 🧪 Verification Standard

Before concluding any work, run the production build to ensure 0 TypeScript compilation errors:

```bash
# Node environment path helper
export PATH="/home/mkk/.nvm/versions/node/$(ls /home/mkk/.nvm/versions/node 2>/dev/null | tail -n 1)/bin:$PATH"

# Build verification
npm run build
```
