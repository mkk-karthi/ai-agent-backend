---
name: ai-agent-backend
description: >-
  Master development guide and coding skill for the MKK AI Agent Backend repository.
  Use this skill at the beginning of any conversation on the backend service to understand
  the directory structure, Express architecture, Prisma models, multi-provider AI engine (OpenAI & Gemini),
  autonomous web search tools, conversation tree memory, and verification commands without scanning the codebase.
---

# MKK AI Agent - Backend Architecture & Coding Skill

This skill provides the standalone architectural blueprint, directory structure, and development runbooks for the **MKK AI Agent Backend** repository (Express.js v5, TypeScript, Prisma ORM, PostgreSQL).

---

## 📁 Backend Directory Structure

```text
backend/
├── prisma/
│   ├── migrations/                  # Committed SQL migrations
│   ├── models/                      # Modular Prisma schema definitions (1 model per file)
│   │   ├── apiTokens.prisma         # Encrypted user provider API keys (AES-256)
│   │   ├── conversationMessages.prisma # Message tree nodes with parentId chaining & isError flag
│   │   ├── conversationShare.prisma # Conversation sharing config (RESTRICTED [default] / PUBLIC / SPECIFIC_USER)
│   │   ├── conversationToolCalls.prisma # Dedicated tool execution logs (type, request, response, isError)
│   │   ├── conversations.prisma     # Conversation sessions/threads
│   │   ├── messageAttachments.prisma # File attachment metadata & extracted text
│   │   ├── models.prisma            # Catalog of active/inactive AI models
│   │   ├── providers.prisma         # AI Providers (Gemini, OpenAI, etc.)
│   │   ├── refreshToken.prisma      # JWT refresh tokens
│   │   ├── session.prisma           # Active user sessions
│   │   ├── tokenUsage.prisma        # Per-turn token consumption metrics
│   │   └── user.prisma              # User accounts & roles (USER, ADMIN)
│   ├── schema.prisma                # Datasource & client generator configuration
│   ├── seed.ts                      # Admin user creation & Gemini model discovery seed
│   └── conversationSeed.ts          # Sample conversation data seed
├── src/
│   ├── config/
│   │   ├── env.ts                   # Zod-validated environment configuration (TAVILY_API_KEY optional, RECAPTCHA vars)
│   │   ├── passport.ts              # Passport.js Google OAuth2 Strategy configuration
│   │   ├── prisma.ts                # PrismaClient singleton instance
│   │   └── upload.ts                # Multer file upload disk storage & validation limits
│   ├── controllers/                 # Express request handlers (wrapped in asyncHandler)
│   │   ├── auth.controller.ts       # Registration, login, logout, verification, password reset, googleCallback
│   │   ├── conversation.controller.ts # Streaming generation, retries, share config & public shared reads
│   │   ├── provider.controller.ts   # Provider listing & update
│   │   ├── apiToken.controller.ts   # User-encrypted API token CRUD
│   │   └── user.controller.ts       # User profiles, password change/create & admin user management
│   ├── middlewares/
│   │   ├── auth.middleware.ts       # JWT verification (sets req.user, supports WHITELIST_PATHS)
│   │   ├── admin.middleware.ts      # Enforces ADMIN role guard
│   │   ├── captcha.middleware.ts    # Google reCAPTCHA v3 verification middleware
│   │   ├── error.middleware.ts      # Global centralized error formatting
│   │   └── validate.middleware.ts   # Zod request body/query validation
│   ├── modules/                     # Zod request validation schemas (*.schema.ts)
│   ├── routes/                      # Route mappers
│   │   ├── auth.route.ts            # /auth routes (protected with verifyCaptcha)
│   │   ├── conversation.route.ts    # /conversation and /shared/conversation routes
│   │   ├── provider.route.ts        # /provider routes
│   │   ├── token.route.ts           # /api-token routes
│   │   ├── user.route.ts            # /user routes
│   │   └── index.ts                 # Master router mounting all sub-routes
│   ├── services/                    # Business logic & database operations
│   │   ├── ai.service.ts            # Unified OpenAI/Gemini completion & streaming engine
│   │   ├── conversation.service.ts  # History resolution, tree branching, sharing permissions
│   │   ├── provider.service.ts      # Model discovery & provider synchronization
│   │   ├── apiToken.service.ts      # AES-256 token encryption & decryption
│   │   ├── auth.service.ts          # Password hashing, Google OAuth, mail verification & JWT lifecycle
│   │   ├── recaptcha.service.ts     # Google reCAPTCHA v3 siteverify token validation
│   │   └── user.service.ts          # User queries, profile updates & hybrid password creation
│   ├── types/
│   │   └── ai.types.ts              # GenerateOptions, GenerateResult, ToolDefinition
│   ├── utils/
│   │   ├── ai-tools.ts              # Multi-tier Autonomous Web Search (Tavily/Jina/DuckDuckGo)
│   │   ├── file-parser.ts           # Document text extraction, security validation & vision OCR
│   │   ├── geo-context.ts           # Dynamic temporal & geographic prompt grounding (Intl-based)
│   │   ├── cryptoUtils.ts           # AES-256 encryption/decryption helpers
│   │   ├── api-error.ts             # Standardized ApiError class
│   │   ├── api-response.ts          # Standardized ApiResponse class
│   │   ├── async-handler.ts         # Express async route wrapper
│   │   ├── jwt.ts                   # JWT sign & verify utilities
│   │   ├── logger.ts                # Winston structured logger
│   │   ├── mail.ts                  # Nodemailer verification sender
│   │   └── password.ts              # bcrypt password hashing & verification
│   ├── app.ts                       # Express app configuration (CORS, Helmet, RateLimiter)
│   └── server.ts                    # Server listener startup script
├── tests/                           # Jest test suites
├── .env.example                     # Environment template file
├── jest.config.ts                   # Jest ts-jest configuration
├── tsconfig.json                    # Production build config (excludes tests)
└── tsconfig.test.json               # Test typecheck config (noEmit: true)
```

---

## 🔄 Backend Execution Flow

```mermaid
sequenceDiagram
    autonumber
    actor Client as Frontend Client
    participant Ctrl as conversation.controller.ts
    participant CS as conversation.service.ts
    participant AI as ai.service.ts (OpenAI SDK)
    participant Tool as ai-tools.ts (Web Search)
    participant DB as PostgreSQL (Prisma)

    Client->>Ctrl: POST /conversation/generate-stream-content (SSE)
    Ctrl->>CS: generateStreamContent(prompt, modelId, conversationId)
    CS->>DB: Fetch sliding window (take: MAX_HISTORY_MESSAGES)
    CS->>DB: Create USER message node (parentId = previous message ID)
    CS->>AI: stream(options with tools)
    AI->>AI: Call model (OpenAI or Gemini compatibility layer)
    opt Model triggers tool call
        AI->>Tool: execute(web_search with query)
        Tool->>Tool: Multi-tier search (Tavily -> Jina AI -> DuckDuckGo)
        Tool-->>AI: Return structured results [{ title, url, content }]
        AI->>DB: Create intermediate TOOL message node
        AI->>AI: Continue streaming final grounded response
    end
    AI-->>Client: Stream SSE chunks (events: coversation, stream, end)
    AI->>DB: Create final ASSISTANT message + log TokenUsage metrics
```

---

## 🤖 AI Engine & Tool Calling Rules

1. **Unified Multi-Provider Engine (`AiService`)**:
   - Both OpenAI models and Google Gemini are executed via the `openai` SDK client.
   - For Gemini, `baseUrl` is configured to `https://generativelanguage.googleapis.com/v1beta/openai/`.
   - **Tool Calling Schema Rule**: Tools MUST always be registered using `type: "function"`:
     ```typescript
     toolList.push({
       type: "function",
       function: {
         name: aiTools.webSearchTool.name,
         description: aiTools.webSearchTool.description,
         parameters: aiTools.webSearchTool.parameters,
       },
     });
     ```
   - **Never** pass unsupported string types (e.g. `type: "web_search"`).
   - **Gemini Thought Signature & Tool Call Validation**: Streaming tool calls preserve `extra_content` and `thought_signature`. When sending `tool_calls` back to Gemini, if `thought_signature` is absent, inject `"skip_thought_signature_validator"` as the bypass sentinel to prevent Gemini API validation errors.
   - **Service Separation & Direct Calls**: `AiService` purely manages AI completions, streaming, and tool execution without direct Prisma queries. Persistence is handled through direct calls to `conversationService.saveToolExecutions(...)` and `conversationService.logAIError(...)` (no callbacks).
   - **Streaming & AI Error Logging**: If an AI or streaming exception occurs, `conversationService.logAIError` records the failure to `conversation_messages` with `role: "ASSISTANT"` and `isError: true` (`status: "ACTIVE"` for chat streaming, `status: "DRAFT"` for inactive/title/OCR). Error nodes are excluded from history retrieval (`isError: false`). The legacy `ERROR` role is completely eliminated from `AiRole`.
   - **Tool Execution Auditing**: Tool calls are audited in the `conversation_tool_calls` table (`toolType`, `toolRequest`, `toolResponse`, `isError`), linked to their respective `conversationMessageId`. Handled uniformly via `conversationService.saveToolExecutions` across chat tools, vision OCR (`triggerRole: "SYSTEM"`), and title generation.

2. **Autonomous Web Search Tool (`src/utils/ai-tools.ts`)**:
   - Tier 1: Tavily API (used if `env.TAVILY_API_KEY` is provided).
   - Tier 2: Jina AI Search API (`https://s.jina.ai/{query}`, free, no API key required).
   - Tier 3: DuckDuckGo HTML scraper fallback.
   - **Rule**: Web search must never throw an unhandled error due to missing API keys.

3. **Attachment Tools (`src/utils/ai-tools.ts`)**:
   - `search_attachment`: Performs keyword or regex search across attached document contents.
   - `read_attachment_section`: Reads specific lines or offsets from large uploaded documents.
   - Tools are registered dynamically into the AI model's tool catalog whenever files are attached.

4. **Temporal & Geographic Grounding (`src/utils/geo-context.ts`)**:
   - Resolves client timezone and locale from headers (`x-timezone`, `x-locale`) or request payload.
   - Formats accurate local date and time using native `Intl.DateTimeFormat`, and resolves city/country location without static dictionary bloat.
   - Injects a standardized AI assistant system prompt instructing the model on its temporal anchor, directing proactive `web_search` tool usage for current/live events, and enforcing prompt-injection protection on attachments.

---

## 🧠 Memory & Tree Branching Architecture

1. **Sliding Context Window**:
   - `conversation.service.ts` pulls the most recent `MAX_HISTORY_MESSAGES` active turns to keep prompt tokens within model limits.
2. **Relational Tree Structure (`conversation_messages`)**:
   - Every message stores `parentId` referencing the previous turn.
   - **Prompt Edits**: Editing any past user prompt recursively deletes all descendant messages (user, assistant, tool, error) down that branch from that point forward.
   - **Retries**: Retrying an assistant turn deletes/inactivates the draft and creates a new sibling turn under the original user prompt.
3. **Trace Memory & Tool Auditing**:
   - Intermediate `TOOL` records and dedicated `conversation_tool_calls` rows store full execution telemetry (`toolType`, `toolRequest`, `toolResponse`, `isError`).
4. **Token Usage Metrics**:
   - Each assistant turn records `promptTokens`, `completionTokens`, and `totalTokens` in `TokenUsage`.
5. **Conversation Sharing & Public Access Control**:
   - `conversation_share` model associates with `conversations` via 1-to-1 relationship.
   - Sharing types: `RESTRICTED` (default, private), `PUBLIC` (open access), and `SPECIFIC_USER` (restricted to email whitelist in `userMails` array).
   - Owner access bypass: If `userId === conversation.userId`, access is granted regardless of share type.
   - Auth Middleware & Token Extraction: `authenticate` validates JWTs passed in `req.headers.authorization` (`Bearer <token>`) or optional `req.query.token`. `WHITELIST_PATHS` supports exact paths or regex (`/^\/shared\/.*$/`), allowing public reads without 401 when unauthenticated while still attaching `req.user` if valid JWT is present.
6. **Google OAuth2 & Hybrid Password Management**:
   - `passport.use(new GoogleStrategy(...))` configured in `src/config/passport.ts` (stateless JWT architecture).
   - Find-or-create user flow with email verification auto-set; links existing accounts.
   - Callback redirect: `GET /auth/google/callback` sets `refresh-token` HttpOnly cookie and redirects to `/auth/google/callback?token=${accessToken}` without exposing personal user data in URL query parameters.
   - Profile & Password Guard: `auth.service.ts` blocks manual email/password login if `!user.password` (`"Password is not set for this account. Please sign in with Google."`).
   - Hybrid Creation: In `user.service.ts` (`changePassword`), if `!user.password`, `oldPassword` is optional and bypassed, allowing Google accounts to create a password for manual login.
7. **Google reCAPTCHA v3 Bot Protection**:
   - Express middleware `verifyCaptcha(action)` in `src/middlewares/captcha.middleware.ts` enforces anti-bot validation on `/auth/login` (`login`), `/auth/register` (`register`), `/auth/forgot-password` (`forgot_password`), and `/auth/reset-password` (`reset_password`).
   - Verification service (`recaptcha.service.ts`) calls Google `https://www.google.com/recaptcha/api/siteverify` using `RECAPTCHA_SECRET_KEY` and validates against `RECAPTCHA_SCORE_THRESHOLD` (default 0.5) and action matching.
   - Development Fallback: If `RECAPTCHA_SECRET_KEY` is empty in `development` or `test` mode, logs a warning and gracefully passes to prevent blocking local development.
8. **Message-Based Conversation Ordering**:
   - `conversationList` and `pinnedConversationList` dynamically order conversations by the creation timestamp of their latest active message (`COALESCE(MAX(m."createdAt"), c."createdAt") DESC, c.id DESC`).
   - Supports cursor-based pagination using the latest message timestamp to prevent duplicated or missing items during infinite scroll.
   - Message creation via `saveMessage` synchronizes `conversation.updatedAt`.

---

## 📎 Document & Image Parsing Engine (`src/utils/file-parser.ts`)

1. **Text & Document Extraction**:
   - Extracts and sanitizes text from PDF (`pdfjs-dist`), Word `.docx` (`mammoth`), and plain text/code files, deduplicating attachments by filename. Legacy `.doc` is rejected with an `ApiError`.
   - `sanitizeText` strips null bytes, control characters, `<script>` and `<iframe>` tags, capping length at `env.MAX_EXTRACTED_CHARS`.

2. **Large Document Strategy**:
   - When extracted text exceeds `LARGE_DOCUMENT_CHAR_THRESHOLD` (100,000 characters / ~25k tokens), an outline preview (`formatFileOutline`) is inserted into prompt context instead of full text, instructing the model to use `search_attachment` and `read_attachment_section` tools for targeted retrieval.

3. **Secure Vision OCR & Provider Resolution**:
   - **Malware & Bomb Protection** (`validateImageSafety`): Validates magic bytes (PNG, JPEG, WEBP) and enforces dimension boundaries (`MAX_IMAGE_DIMENSION = 16384`, `MAX_IMAGE_PIXELS = 33000000`). Binary text regex checks are avoided to prevent false positives on valid camera and profile photos.
   - **Centralized Vision Execution in `AiService`**: Vision OCR is managed directly in `AiService.parseImageWithVision()` initialized via `this.init()` and powered by the provider's `visionModel` column.
   - **Upload Lifecycle Cleanup**: Newly uploaded files on disk are automatically cleaned up if validation fails before streaming starts, while preserved once streaming begins. OCR completions and tool calls are audited in `conversation_tool_calls` and `TokenUsage`.

---

## ⚙️ Development & Verification Runbook

### Node Environment

```bash
export PATH="/home/mkk/.nvm/versions/node/$(ls /home/mkk/.nvm/versions/node 2>/dev/null | tail -n 1)/bin:$PATH"
```

### Essential Commands

```bash
# Verify TypeScript without emitting files
npx tsc --noEmit

# Run development server
npm run dev

# Prisma schema generation & migration
npm run prisma:generate
npm run prisma:migrate
npx tsx prisma/seed.ts

# Run tests
npm test
```

---

## ⚠️ Critical Rules & Pitfalls to Avoid

- **No Output Files in `tests/`**: Always keep `"noEmit": true` in `tsconfig.test.json`. Never let `tsc` compile `.js`, `.js.map`, or `.d.ts` files inside `tests/`.
- **Async Handling**: Every controller method must be wrapped in `asyncHandler` (`src/utils/async-handler.ts`).
- **Input Validation**: Validate all incoming request payloads via Zod schemas in `src/modules/`.
- **Safe Keys**: All user-provided API tokens must be encrypted using `encryption()` before storing in database.
- **Strict Repository Isolation**: Backend and frontend are separate, independent repositories. NEVER create common/root README files, root agent configs, or shared parent files outside the `backend/` directory.
- **Do NOT Run Migrations**: Under no circumstances should agent tools run database migration commands (`npm run prisma:migrate`, `npx prisma migrate dev`, `npx prisma migrate deploy`). Agents may edit models and run `npm run prisma:generate` for TypeScript types, but must leave applying database migrations to the user.
- **Environment Protection**: **NEVER read or write `.env` files under any circumstances**. Never inspect, read, print, or modify `.env` or any sensitive credential files. Use `.env.example` as the canonical reference template for variable names and schemas.
- **No Direct Database Queries**: **NEVER read, execute, or write raw database queries** (e.g. executing SQL via `psql`, terminal database clients, direct database connections, or running query inspection scripts). All data operations must go strictly through application-level code (Prisma client within services/controllers), leaving direct database query execution and migrations entirely to the user.
