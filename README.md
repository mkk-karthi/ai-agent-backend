# MKK AI Agent - Backend

A fast, reliable backend API server for the MKK AI Agent platform. Built with **Node.js**, **Express.js v5**, **TypeScript**, **Prisma ORM**, and **PostgreSQL**.

It powers user accounts, real-time streaming conversations, file processing, and communicates with AI providers (OpenAI and Google Gemini) with automatic web search capabilities.

---

## 🔗 Project Links

- **Backend (This Repository)**: [https://github.com/mkk-karthi/ai-agent-backend](https://github.com/mkk-karthi/ai-agent-backend)
- **Frontend Repository**: [https://github.com/mkk-karthi/ai-agent-frontend](https://github.com/mkk-karthi/ai-agent-frontend)

---

## 📸 Screenshots

### 💬 User Experience

#### 1. Live Chat Conversation & File Processing
![Conversation & File Processing](docs/images/chat-interface.png)

#### 2. Clean New Chat Interface
![New Chat Interface](docs/images/user-new-chat.png)

#### 3. AI Tools & Agents Directory
![AI Tools Directory](docs/images/user-tools.jpg)

#### 4. Agent Execution with Dynamic Inputs
![Agent Execution](docs/images/user-agent-dialog.jpg)

### 📊 Admin Portal

#### 1. Real-Time Analytics Dashboard
![Admin Dashboard](docs/images/dashboard.png)

#### 2. Tools & Agents Management
![Tools & Agents Management](docs/images/admin-tools.png)

#### 3. Dynamic Agent Builder & System Prompt
![Agent Configuration](docs/images/admin-agent-form.jpg)

#### 4. AI Providers & Model Discovery
![AI Providers & Models](docs/images/admin-providers.png)

#### 5. User Directory & Access Control
![Users Management](docs/images/admin-users.png)

---

## ✨ Features at a Glance

- ⚡ **Live Streaming Responses (SSE)**: Streams AI answers word-by-word directly to the user as they are generated.
- 🕒 **Timezone & Location Awareness**: Automatically provides the AI with the user's current date, time, and location so answers are always accurate and up-to-date.
- 🌐 **Automatic Web Search**: When a prompt requires current information, the AI searches the internet on the fly (supporting Tavily, Jina AI, and DuckDuckGo fallback).
- 🤖 **Multiple AI Providers**: Switch between OpenAI (GPT-4o), Google Gemini (Gemini 2.5/2.0 Flash), and Groq (`openai/v1`) through one unified interface.
- 🧰 **AI Tools & Specialized Agents**: Group specialized agents under tools (e.g., "Job Search" $\rightarrow$ "Tailor CV", "Interview Prep"). Each agent supports dynamic input fields (text, select options, document and image uploads up to 5MB), configurable AI parameters (`temperature` 0.1–1.0, `maxTokens` up to model limits), and isolated custom system prompts.
- 🌳 **Smart Chat Memory & Non-Destructive Branching**: Saves conversation history with tree branching. Editing an earlier message non-destructively marks previous message turns as inactive and branches cleanly without losing context.
- 📎 **Unified Multimodal File & Vision OCR Parsing**:
  - Native document parsing for PDF, Word (`.docx`, `.doc`), Excel spreadsheets (`.xlsx`, `.xls`), and plain text/code files.
  - Image processing (PNG, JPEG, WEBP) directly via multimodal Vision AI.
  - Automatic Scanned / Raster PDF Vision OCR: Extracts embedded JPEG streams when PDFs have zero extractable text layer and processes pages through multimodal vision models.
  - Dynamic token scaling: Allocates between 1,024 (`parserMinTokens`) and 16,384 (`parserMaxTokens`) tokens proportional to file byte size and page count.
  - Large documents (>100k characters) automatically support targeted section searching.
- ⚠️ **Resilient Streaming & Autonomous Error Recovery**: Gracefully handles multi-round tool loops, catches interrupted streams, and automatically retries transient rate limits (429), timeouts (408), and service unavailabilities (503) with exponential backoff and error auditing.
- 🔗 **Flexible Chat Sharing**:
  - **Restricted (Default)**: Private to the conversation owner.
  - **Public**: Anyone with the link can view the conversation in read-only mode.
  - **Specific Users**: Only designated email addresses can access the chat.
- 🔑 **Google & GitHub Sign-In + Email Authentication**:
  - One-click Google and GitHub OAuth2 sign-in (`GET /auth/:provider`, `GET /auth/:provider/callback`) with automatic error redirects.
  - Email and password signup with Gmail-compatible OTP password reset emails (table-based HTML + plain-text part for automatic Gmail "Copy code" highlighting).
  - Short-lived OTPs, verification tokens, and refresh tokens are stored in Redis with automatic TTL expiration.
  - OAuth users can create a password anytime.
- 🛡️ **Bot Protection (reCAPTCHA v3)**: Protects login, registration, and password reset endpoints from automated bots.
- 🪙 **Token Usage Tracking & Rolling Quotas**: Counts prompt and completion tokens for every message turn with configurable Hourly, Daily, and Monthly rolling limit windows evaluated in Redis and PostgreSQL with strict validation and cascading fallback defaults.
- ⚡ **Node.js Cluster Mode & Cross-Worker IPC**: Multi-core cluster mode with automatic process self-healing and IPC message forwarding for actions like stop-streaming across worker instances.
- 🛑 **Fine-Grained Stop Stream & Socket Cancellation**: Clean cancellation across AI completions, multimodal file parsing, and external tool calls (web search) via propagated `AbortSignal` and client disconnect detection (`req.on("close")`), cleanly preserving user inputs and attachments.
- 👍 **Message Feedback**: Thumbs up and thumbs down feedback per message turn with instant UI mutations.
- 🔒 **Admin-Managed Provider Credentials**: Centralized provider tokens (OpenAI and Google Gemini) securely managed by system administrators.

---

## 🛠️ Tech Stack

| Tool                        | Purpose        | Why We Use It                                         |
| :-------------------------- | :------------- | :---------------------------------------------------- |
| **Node.js & Express.js 5**  | Web Server     | Fast, lightweight, and modern API framework           |
| **TypeScript**              | Language       | Type-safe code that catches bugs early                |
| **PostgreSQL & Prisma ORM** | Database       | Reliable data storage with type-safe schema and migrations |
| **OpenAI SDK**              | AI Engine      | Unified client for OpenAI, Google Gemini, and Groq APIs |
| **Redis (`ioredis`)**       | Cache & Auth   | Stores OTPs, refresh tokens, provider/user caches, SSE pub/sub, and distributed rate limits |
| **Passport.js**             | Authentication | Google and GitHub OAuth2 authentication               |
| **Zod**                     | Validation     | Validates all incoming request data                   |
| **bcrypt & crypto**         | Security       | Secure password hashing and AES-256 key encryption    |
| **reCAPTCHA v3**            | Anti-Bot       | Invisible score-based bot protection                  |

---

## 📁 Project Folder Structure

```text
backend/
├── prisma/
│   ├── models/                  # Database models (one file per table)
│   │   ├── agentFields.prisma   # Dynamic input fields for agents
│   │   ├── agents.prisma        # AI Agents with isolated system prompts
│   │   ├── apiTokens.prisma     # Encrypted user API keys
│   │   ├── conversationMessages.prisma # Chat messages with tree history
│   │   ├── conversationShare.prisma    # Sharing settings (Restricted, Public, Specific Users)
│   │   ├── conversationToolCalls.prisma # Audit logs for tool executions
│   │   ├── conversations.prisma # Chat sessions with agent association
│   │   ├── messageAttachments.prisma   # File attachments and extracted text
│   │   ├── models.prisma        # AI models catalog
│   │   ├── providers.prisma     # AI providers (OpenAI, Gemini, Groq)
│   │   ├── tokenUsage.prisma    # Token usage per message
│   │   ├── tools.prisma         # Tool categories (e.g., Job Search)
│   │   └── user.prisma          # User accounts and roles (USER, ADMIN)
│   ├── schema.prisma            # Main Prisma configuration
│   └── seed.ts                  # Seeds initial admin user, tools, and AI models
├── src/
│   ├── config/                  # App configuration, environment, Prisma, and upload setup
│   ├── controllers/             # HTTP route handlers (Auth, Chat, Tools, Agents, Providers)
│   ├── middlewares/             # JWT auth, role guards, reCAPTCHA, and error handling
│   ├── modules/                 # Zod validation schemas
│   ├── routes/                  # Express route definitions
│   ├── services/                # Business logic (stream orchestration, conversation history, AI engine, auth, tools)
│   │   ├── stream.service.ts    # Dedicated streaming lifecycle, rollback, Redis Pub/Sub & cluster cancellation
│   │   ├── conversation.service.ts # History tree branching, sharing & feedback
│   │   ├── ai.service.ts        # Unified OpenAI/Gemini completion engine
│   │   ├── provider.service.ts  # Provider limits, token quotas & analytics
│   │   └── tool.service.ts      # Tool category & dynamic agent management
│   ├── utils/                   # Helpers (file parser, web search, geo context, encryption)
│   ├── app.ts                   # Express application setup
│   └── server.ts                # Server listener entry point
├── tests/                       # Automated test suites
├── .env.example                 # Environment variables template
├── package.json                 # Project dependencies and scripts
└── tsconfig.json                # TypeScript compiler configuration
```

---

## 🚀 Getting Started

Follow these steps to get the backend running locally.

### Prerequisites

- **Node.js** (v18 or higher)
- **PostgreSQL** (v14 or higher running on your system)
- **npm** (comes with Node.js)

### Step 1: Install Dependencies

```bash
cd backend
npm install
```

### Step 2: Set Up Environment Variables

Copy the example environment file:

```bash
cp .env.example .env
```

Open `.env` in your text editor and set your credentials:

- `DATABASE_URL`: Your PostgreSQL connection string (e.g., `postgresql://postgres:password@localhost:5432/ai_agent_db`).
- `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET`: Random secret strings (at least 32 characters) for JWT tokens.
- `ENCRYPTION_KEY`: A 32-character string used to encrypt stored API keys.
- `GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET`: (Optional) Google OAuth credentials.
- `RECAPTCHA_SECRET_KEY`: (Optional) Google reCAPTCHA v3 secret key.

> [!NOTE]
> General app limits (upload size limits, file types, and dynamic agent constraints) are centralized in `src/config/app.config.ts`. You do not need to duplicate them in `.env`.

> [!CAUTION]
> **Never commit `.env` to GitHub.** It contains private secrets and database credentials.

### Step 3: Run Database Migrations & Seed Data

```bash
# Apply database migrations
npm run prisma:migrate

# Seed default admin user, AI models, and initial tools
npx tsx prisma/seed.ts
```

> **Default Admin Credentials:**
>
> - Email: `admin@gmail.com`
> - Password: `Admin@123`

### Step 4: Start the Development Server

```bash
npm run dev
```

The server will start at **`http://localhost:5000`**.

### Step 5: Build for Production

```bash
npm run build
npm start
```

---

## 💡 How Key Features Work

### 1. Live Chat Streaming Architecture (`stream.service.ts`)

1. **Synchronous Pre-Stream Persistence**: `POST /conversation/generate-stream` and `POST /conversation/retry-stream` delegate to `streamService.prepareStreamChat(...)`, which validates models/quotas, parses uploaded files concurrently, saves the `USER` message and attachments in PostgreSQL, and initializes Redis before returning HTTP 200 `{ conversationId, isStreaming: true, messageId }`.
2. **Asynchronous Background Streaming**: Once the user message and attachments exist in DB, `streamService.executeBackgroundStream(...)` starts in the background, streaming tokens word-by-word into Redis pub/sub.
3. **Context Assembly**: Retrieves recent conversation history messages (up to `maxHistoryMessages`) and resolves parent message chains.
4. **Two-Phase Safe Branch Rollback**:
   - When editing an earlier prompt or retrying a turn, older descendant messages down that branch are soft-deleted (`status: "INACTIVE"`, `deletedAt: new Date()`).
   - Old file attachment deletions are deferred until the AI stream actually begins generating tokens.
   - If user cancels before AI streaming starts, previous messages are restored (`status: "ACTIVE"`, `deletedAt: null`), the newly created message is soft-deleted, and unparsed files are removed.
5. **Streaming Engine**:
   - Words stream to the client in real time via Server-Sent Events (SSE).
   - In-flight web search tools and document extraction are executed dynamically as tool calls.
6. **Completion & Resilience**:
   - Saves the final assistant turn, records estimated and actual token metrics in PostgreSQL, and permanently purges deferred attachments upon success.
   - Decoupled error logging: Errors during AI turns invoke `streamService.logAIError` to record failures without circular service dependencies.

### 2. Autonomous Web Search

1. When a question requires current real-world information, the AI calls the web search tool.
2. The server queries:
   - **Tavily API** (if an API key is provided).
   - **Jina AI** (free, no API key needed).
   - **DuckDuckGo** (fallback scraper).
3. Results are returned to the AI to form an accurate, cited answer.

### 3. AI Tools & Specialized Agents

1. **Tools**: Act as high-level categories (e.g., "Job Search", "Coding Assistant").
2. **Agents**: Specialized assistants belonging to a tool (e.g., "Tailor CV", "Interview Coach").
3. **Dynamic Fields**: Each agent can define up to 5 user input fields (small text, long text, select dropdown, documents, or images).
4. **Configurable Model Parameters**: Admins can customize `temperature` (0.1–1.0) and `maxTokens` per agent, with defaults pulled dynamically from `appConfig.ai`.
5. **Isolated System Prompts**: Agent system prompts guide the AI behind the scenes and are never exposed in user chat logs or API responses.

### 4. Unified Multimodal File & Document Processing

- **Consolidated AI Parser (`AiService.parseFileWithAi`)**: Merges document and image parsing into a single unified completion pipeline, eliminating redundant API calls.
- **Documents & Spreadsheets**: Native extraction for PDF, DOCX, Excel (`.xlsx`, `.xls` via `xlsx`), Markdown, and plain text/code files. Large files (>100k characters) generate an outline preview and let the AI search specific sections on demand.
- **Scanned / Raster PDF Vision OCR**: When a PDF has zero extractable text (e.g., image scans), embedded DCTDecode JPEG streams (`extractJpegImagesFromPdf`) are automatically extracted and passed to the multimodal vision model as page images.
- **Images**: Validated for safety (magic bytes and dimensions) before running Vision AI extraction.
- **Dynamic Token Budget**: Tokens scale dynamically based on byte size (`Math.ceil(buffer.length / 256)`) and page count (`pages * 800`), clamped between `parserMinTokens` (1,024) and `parserMaxTokens` (16,384 for files up to 5MB) in `app.config.ts`.
- **Fault-Tolerant Retries**: AI file parsing runs inside rounds and retry loops with exponential backoff for HTTP 408/429/503 errors and structured error auditing (`logAIError`).
- **Privacy-Hardened Logs**: Server logs intentionally omit sensitive file paths, user IDs, and auth headers.
- **Auto-Cleanup**: Files uploaded on aborted or failed requests are automatically cleaned up from disk.

### 5. Chat Sharing & Privacy

- `RESTRICTED` (default): Only the owner can view the chat.
- `PUBLIC`: Anyone with the link can view the conversation in read-only mode at `/shared/conversation/:id`.
- `SPECIFIC_USER`: Only designated email addresses can access the conversation.

### 6. Node.js Cluster Mode & Multi-Instance Stop Stream Distribution

- **Multi-Core Scaling**: When `ENABLE_CLUSTER=true`, the primary process forks worker instances matching the system CPU core count to distribute high-throughput SSE streams and file extraction workloads.
- **Self-Healing Workers**: If any worker crashes or terminates unexpectedly, the primary process automatically logs the exit and spawns a replacement worker immediately.
- **Distributed Stop Stream Architecture (`streamPubSubService` & Cluster IPC)**:
  - **Multi-Instance Scale (Redis Pub/Sub)**: When Redis is available, stop-stream commands publish to `REDIS_STREAM_STOP_CHANNEL`, instantly alerting worker nodes across horizontal containers or server instances.
  - **Cross-Worker IPC**: In multi-process cluster mode, workers communicate `STOP_STREAM` events via `process.send` to the primary process, which broadcasts to all child workers.
  - **Local Fallback**: Manages an in-memory `activeStreams` map (`conversationId -> AbortController`) when running in single-worker mode.
- **Graceful Shutdown**: Catches `SIGINT` and `SIGTERM` signals, closes active HTTP listeners, terminates child workers cleanly, and closes Prisma and Redis database connections.

### 7. Graceful Stream Cancellation & Navigation Resilience

- **End-to-End `AbortSignal` Propagation**: The active `AbortController` from `streamService` is forwarded through the entire pipeline:
  - `streamChat` $\rightarrow$ `extractFileContent` $\rightarrow$ `parseFileWithAiFallback` $\rightarrow$ `AiService.parseFileWithAi`.
  - `streamChat` $\rightarrow$ `recordAndExecuteTools` $\rightarrow$ `callTool` $\rightarrow$ `tool.execute`.
- **Client Navigation vs. Explicit Stop**:
  - **Navigating Away**: When a user switches to another conversation during active streaming, the client disconnects its local reader while the backend server process persists streaming to completion in the background, saving the response safely.
  - **Explicit Stop**: Clicking **Stop** fires `POST /conversation/stop-stream`, which triggers abort across Redis Pub/Sub and cluster IPC, terminating provider and tool connections immediately.
- **Cancellation During Multimodal File Parsing**:
  - In-flight AI document/image parsing calls abort immediately.
  - The user prompt message and uploaded attachments are persisted in PostgreSQL as valid `ACTIVE` records.
  - Uploaded files are preserved on disk so user context and uploaded materials are not lost.
  - Terminates cleanly before generating a partial or blank assistant response.
- **Cancellation During Tool Execution (Web Search)**:
  - Web search HTTP requests (`fetch` via Tavily, Jina, DuckDuckGo) combine the abort signal with timeouts using `AbortSignal.any([signal, timeout])` and terminate immediately upon user cancellation.
  - In-flight tool loops break without injecting artificial error records into the AI model's context.
  - Any partial assistant text generated prior to cancellation is saved as an `ACTIVE` turn with estimated token metrics recorded.
- **Minimal, Focused Logging**:
  - Avoids noisy debug log spam; logs warnings (`logger.warn`) when an external call is aborted by the user and logs errors (`logger.error`) strictly on genuine network/provider failures.

### 8. Token Limits, Validation & Cascading Quotas

- **Three Rolling Limit Windows**: Admin can configure rolling token quota windows per AI provider:
  - **Hourly Limit** (`maxHourlyTokens`): Evaluated over a rolling 1-hour window.
  - **Daily Limit** (`maxDailyTokens`): Evaluated over a rolling 24-hour window.
  - **Monthly Limit** (`maxMonthlyTokens`): Evaluated over a rolling 30-day window.
- **Hierarchical Limit Validation**:
  - At least one limit field is required.
  - Strictly enforces: `Hourly <= Daily <= Monthly`.
  - Daily limit cannot exceed `Hourly * 24`.
  - Monthly limit cannot exceed `Daily * 30` (or `Hourly * 24 * 30`).
- **Cascading Fallback Logic**:
  - When an admin sets a Monthly limit but leaves Daily and Hourly empty, the empty limits automatically cascade and populate to the Monthly limit.
  - When an admin sets a Daily limit but leaves Hourly empty, the Hourly limit automatically cascades and populates to the Daily limit.

---

## 📡 API Endpoints Summary

| Group             | Method & Route                               | Description                                                                |
| :---------------- | :------------------------------------------- | :------------------------------------------------------------------------- |
| **Auth**          | `POST /auth/register`                        | Register a new account (protected with reCAPTCHA)                          |
|                   | `POST /auth/login`                           | Log in with email and password                                             |
|                   | `POST /auth/logout`                          | Log out and clear cookies                                                  |
|                   | `GET /auth/:provider`                        | Initiate OAuth2 login (`google` or `github`)                               |
|                   | `GET /auth/:provider/callback`               | OAuth2 redirect callback (`google` or `github`)                            |
|                   | `POST /auth/forgot-password`                 | Request password reset email                                               |
|                   | `POST /auth/reset-password`                  | Complete password reset with OTP                                           |
| **Conversations** | `POST /conversation/create`                  | Create a new conversation session                                          |
|                   | `POST /conversation/generate-stream`         | Stream AI chat response (supports file attachments)                        |
|                   | `POST /conversation/retry-stream`            | Retry or regenerate an AI response                                         |
|                   | `POST /conversation/stop-stream`             | Stop active AI stream, file parsing, and tool calls (broadcast across cluster) |
|                   | `GET /conversation/list`                     | List user's conversations                                                  |
|                   | `DELETE /conversation/:id`                   | Delete a conversation                                                      |
|                   | `POST /conversation/share`                   | Update sharing permissions (Restricted, Public, Specific)                   |
|                   | `GET /conversation/attachment/:id`           | Download or view attached file                                             |
|                   | `PUT /conversation/feedback`                 | Submit message feedback (LIKE, DISLIKE, or null)                          |
| **Public Shared** | `GET /shared/conversation/:id`               | Read a publicly shared conversation                                        |
|                   | `GET /shared/attachment/:id`                 | View attachment from a shared conversation                                 |
| **Providers**     | `GET /provider`                              | List providers and models                                                  |
|                   | `GET /provider/limits`                       | Get current rolling quota window limits and usage for user                 |
|                   | `PUT /provider/:id`                          | Update provider token limits & status (Admin)                              |
|                   | `PATCH /provider/model/:id`                  | Toggle model active status (Admin)                                         |
|                   | `POST /provider/sync-model/:id`              | Sync latest models from AI provider (Admin)                                |
|                   | `GET /provider/token-usage`                  | Token usage timeseries for Admin Dashboard (Admin)                         |
|                   | `GET /provider/provider-usage`               | Provider adoption and user activity breakdown (Admin)                      |
|                   | `GET /provider/model-usage`                  | Model usage metrics breakdown (Admin)                                      |
|                   | `GET /provider/dashboard-stats`              | High-level KPI metrics summary (Admin)                                     |
| **Tools**         | `GET /tool`                                  | List active tools (all tools for Admin)                                    |
|                   | `GET /tool/:id`                              | Get tool details with its agents                                           |
|                   | `POST /tool`                                 | Create a tool (Admin)                                                      |
|                   | `PUT /tool/:id`                              | Update tool details (Admin)                                                |
|                   | `PATCH /tool/:id/status`                     | Toggle tool active/inactive status (Admin)                                 |
|                   | `DELETE /tool/:id`                           | Delete a tool and its agents (Admin)                                       |
| **Agents**        | `GET /agent`                                 | List agents with optional filters                                          |
|                   | `GET /agent/field-types`                     | Get available dynamic input field types                                    |
|                   | `GET /agent/:id`                             | Get agent details and dynamic fields                                       |
|                   | `POST /agent`                                | Create an agent with thumbnail and fields (Admin)                          |
|                   | `PUT /agent/:id`                             | Update an agent (Admin)                                                    |
|                   | `PATCH /agent/:id/status`                    | Toggle agent active/inactive status (Admin)                                |
|                   | `DELETE /agent/:id`                          | Soft delete an agent (Admin)                                               |
| **Config**        | `GET /config`                                | Get public application configuration (limits, dynamic field rules)         |
| **User**          | `GET /user/:id`                              | Get user profile                                                           |
|                   | `PUT /user`                                  | Update profile information                                                 |
|                   | `POST /user/change-password`                 | Change password (or set initial password for Google users)                 |

---

## 📄 License

This project is licensed under the MIT License.
