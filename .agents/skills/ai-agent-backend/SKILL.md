---
name: ai-agent-backend
description: >-
  Master development guide and coding skill for the MKK AI Agent Backend repository.
  Use this skill at the beginning of any conversation on the backend service to understand
  the directory structure, Express architecture, Prisma models, multi-provider AI engine (OpenAI & Gemini),
  autonomous web search tools, conversation tree memory, and verification commands without scanning the codebase.
---

# MKK AI Agent - Backend Architecture & Coding Skill

This skill is the architectural guide and development reference for the **MKK AI Agent Backend** repository (Node.js, Express.js v5, TypeScript, Prisma ORM, PostgreSQL).

---

## 📁 Directory Structure

```text
backend/
├── prisma/
│   ├── migrations/                  # Committed SQL migrations
│   ├── models/                      # Modular Prisma schema definitions (one model per file)
│   │   ├── agentFields.prisma       # Dynamic input fields for agents (text, select, file uploads)
│   │   ├── agents.prisma            # AI Agents with isolated system prompts & tool links
│   │   ├── apiTokens.prisma         # Encrypted user provider API keys (AES-256)
│   │   ├── conversationMessages.prisma # Message tree nodes with parentId chaining & isError flag
│   │   ├── conversationShare.prisma # Sharing configuration (RESTRICTED, PUBLIC, SPECIFIC_USER)
│   │   ├── conversationToolCalls.prisma # Dedicated tool execution logs (request, response, error)
│   │   ├── conversations.prisma     # Conversation threads (with agentId & agentSubmittedDetails)
│   │   ├── messageAttachments.prisma # File attachment metadata & extracted text
│   │   ├── models.prisma            # Catalog of active/inactive AI models
│   │   ├── providers.prisma         # AI Providers (OpenAI, Gemini)
│   │   ├── refreshToken.prisma      # JWT refresh tokens
│   │   ├── session.prisma           # Active user sessions
│   │   ├── tokenUsage.prisma        # Per-message token consumption
│   │   ├── tools.prisma             # Tool categories (e.g. Job Search)
│   │   └── user.prisma              # User accounts & roles (USER, ADMIN)
│   ├── schema.prisma                # Datasource & generator config
│   └── seed.ts                      # Admin user creation, model discovery, and tool seeds
├── src/
│   ├── config/
│   │   ├── app.config.ts            # Central non-sensitive app settings & publicConfig export
│   │   ├── env.ts                   # Validated environment secrets (credentials, keys, ports)
│   │   ├── passport.ts              # Passport.js Google OAuth2 strategy configuration
│   │   ├── prisma.ts                # PrismaClient singleton instance
│   │   └── upload.ts                # Multer file upload disk storage & limits
│   ├── controllers/                 # Express request handlers (wrapped in asyncHandler)
│   │   ├── agent.controller.ts      # Agent CRUD, status toggling, and field types
│   │   ├── auth.controller.ts       # Registration, login, logout, verification, password reset
│   │   ├── config.controller.ts     # Public config handler (GET /config)
│   │   ├── conversation.controller.ts # Streaming chat, retries, sharing, and attachment downloads
│   │   ├── provider.controller.ts   # Provider listing & model synchronization
│   │   ├── apiToken.controller.ts   # User API token management
│   │   ├── tool.controller.ts       # Tool CRUD and status toggling
│   │   └── user.controller.ts       # User profiles, password changes, and admin users
│   ├── middlewares/
│   │   ├── auth.middleware.ts       # JWT verification (populates req.user)
│   │   ├── admin.middleware.ts      # Enforces ADMIN role guard
│   │   ├── captcha.middleware.ts    # Google reCAPTCHA v3 verification
│   │   ├── error.middleware.ts      # Global centralized error handler
│   │   └── validate.middleware.ts   # Zod request validation and upload cleanup
│   ├── modules/                     # Zod request schemas (*.schema.ts)
│   ├── routes/                      # Route mappers (agent, auth, config, conversation, tool, user)
│   ├── services/                    # Business logic & database operations
│   │   ├── agent.service.ts         # Agent persistence, field relations, system prompts
│   │   ├── ai.service.ts            # Unified OpenAI/Gemini completion & streaming engine
│   │   ├── conversation.service.ts  # History resolution, tree branching, sharing permissions
│   │   ├── tool.service.ts          # Tool category persistence & status toggling
│   │   ├── auth.service.ts          # Auth lifecycle, hashing, tokens
│   │   └── user.service.ts          # User queries and profile updates
│   ├── types/                       # Shared TypeScript interfaces (AI options, tools)
│   ├── utils/
│   │   ├── agent-validator.ts       # Dynamic input field validation & file checks
│   │   ├── ai-tools.ts              # Multi-tier web search (Tavily/Jina/DuckDuckGo) & file tools
│   │   ├── file-parser.ts           # Document text extraction & Vision OCR
│   │   ├── geo-context.ts           # Timezone & location prompt grounding
│   │   ├── cryptoUtils.ts           # AES-256 encryption/decryption helpers
│   │   └── logger.ts                # Winston structured logger
│   ├── app.ts                       # Express app setup (CORS, Helmet, RateLimiter, static files)
│   └── server.ts                    # Server startup script
├── tests/                           # Jest test suites
├── .env.example                     # Environment template file
├── package.json                     # Dependencies & scripts
└── tsconfig.json                    # TypeScript compiler configuration
```

---

## 🔄 Backend Execution Flow

```mermaid
sequenceDiagram
    autonumber
    actor Client as Frontend Client
    participant Ctrl as conversation.controller.ts
    participant CS as conversation.service.ts
    participant AI as ai.service.ts
    participant Tool as ai-tools.ts (Web Search)
    participant DB as PostgreSQL (Prisma)

    Client->>Ctrl: POST /conversation/generate-stream-content (SSE)
    Ctrl->>CS: generateStreamContent(prompt, modelId, conversationId)
    CS->>DB: Fetch recent messages (up to MAX_HISTORY_MESSAGES)
    CS->>DB: Create USER message node (parentId = previous message ID)
    CS->>AI: stream(options with tools)
    AI->>AI: Call AI model (OpenAI or Gemini)
    opt Model calls search tool
        AI->>Tool: execute(web_search with query)
        Tool->>Tool: Search (Tavily -> Jina AI -> DuckDuckGo)
        Tool-->>AI: Return search results
        AI->>DB: Save TOOL execution record
        AI->>AI: Continue streaming final grounded response
    end
    AI-->>Client: Stream SSE chunks to client
    AI->>DB: Save ASSISTANT message & log token usage
```

---

## 🤖 AI Engine & Tools Architecture

1. **Unified Multi-Provider Engine (`AiService`)**:
   - Both OpenAI and Google Gemini run through the `openai` SDK client.
   - For Gemini, `baseUrl` points to `https://generativelanguage.googleapis.com/v1beta/openai/`.
   - Always register tools using standard function format: `type: "function"`.
   - Streaming tool calls preserve `extra_content` and `thought_signature`. When sending tool responses back to Gemini without a signature, use sentinel `"skip_thought_signature_validator"`.
   - Failed streaming turns are stored with `role: "ASSISTANT"` and `isError: true` so users can retry, while excluding them from future history context.
   - Tool executions are audited in `conversation_tool_calls` (`toolType`, `toolRequest`, `toolResponse`, `isError`).

2. **Autonomous Web Search (`src/utils/ai-tools.ts`)**:
   - Tier 1: Tavily API (if `TAVILY_API_KEY` is provided).
   - Tier 2: Jina AI Search API (free, no API key required).
   - Tier 3: DuckDuckGo HTML scraper fallback.
   - Web search always falls back gracefully and never crashes when an API key is missing.

3. **Attachment Tools (`src/utils/ai-tools.ts`)**:
   - `search_attachment`: Keyword search across attached document contents.
   - `read_attachment_section`: Reads specific sections or line offsets from large documents.

4. **Timezone & Location Grounding (`src/utils/geo-context.ts`)**:
   - Resolves user timezone and locale from headers (`x-timezone`, `x-locale`) or request body.
   - Generates the user's current date and time so the AI gives accurate, timely answers.

---

## 🧠 Chat Memory & Tree Branching

1. **Sliding Context Window**:
   - Loads the most recent messages (configured in `appConfig.conversations.maxHistoryMessages`) to keep prompts within model token limits.
2. **Tree Branching (`conversation_messages`)**:
   - Every message stores a `parentId` referencing the preceding message.
   - Editing an earlier prompt automatically prunes descendant messages down that branch.
   - Retrying a message inactivates the failed turn and creates a fresh sibling turn under the original prompt.
3. **Conversation Sharing**:
   - `RESTRICTED`: Private to the owner.
   - `PUBLIC`: Open read-only access.
   - `SPECIFIC_USER`: Access restricted to emails in `userMails`.
   - The conversation owner always retains access regardless of sharing setting.
4. **Google Sign-In & Passwords**:
   - Google users log in seamlessly via OAuth2.
   - Google accounts can optionally create a password anytime in settings without needing an "old password".

---

## 📎 File Processing (`src/utils/file-parser.ts`)

1. **Text & Document Extraction**:
   - Extracts and sanitizes text from PDF, DOCX, and text/code files.
   - Documents exceeding 100,000 characters automatically provide an outline preview so the AI uses attachment search tools for specific sections.
2. **Vision OCR**:
   - Validates image magic bytes and enforces size limits before running Vision AI.
3. **Upload Cleanup**:
   - Temporary uploads are cleaned up from disk if request validation fails.

---

## ⚙️ Development Commands

```bash
# Verify TypeScript without emitting files
npx tsc --noEmit

# Run development server
npm run dev

# Prisma schema generation & migrations
npm run prisma:generate
npm run prisma:migrate
npx tsx prisma/seed.ts

# Run tests
npm test
```

---

## ⚠️ Key Development Rules

- **No Mutating Git Commands**: Do NOT run `git add`, `git commit`, `git push`, or `git checkout`. Leave all changes as working tree edits for the user to review.
- **Never Touch `.env`**: Never read or write live `.env` files. Always use `.env.example` as the canonical template.
- **Do NOT Run Migrations**: Never run migration commands like `prisma migrate dev`. You may edit Prisma models and run `npm run prisma:generate`, but leave migration execution to the user.
- **Centralized App Settings (`app.config.ts`)**: Non-sensitive limits and constants live in `src/config/app.config.ts`. The `.env` file is strictly reserved for sensitive secrets, credentials, and ports.
- **Agent System Prompt Security**: Agent system prompts must NEVER be exposed in user-facing endpoints or chat messages. They are injected internally during stream generation.
- **Dynamic Field Limits**: Each agent supports between 1 and 5 dynamic input fields (`appConfig.agent.maxDynamicFields = 5`). Duplicate field keys are not allowed.
- **Async & Error Handling**: Every controller method must be wrapped in `asyncHandler`. Validate all request inputs with Zod schemas.
- **Encrypted Keys**: User API keys must always be encrypted with AES-256 before database storage.
