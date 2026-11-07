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
- 🤖 **Multiple AI Providers**: Seamlessly switches between OpenAI (GPT-4o) and Google Gemini (Gemini 2.5/2.0 Flash) with a unified interface.
- 🧰 **AI Tools & Specialized Agents**: Group specialized agents under tools (e.g., "Job Search" $\rightarrow$ "Tailor CV", "Interview Prep"). Each agent supports dynamic input fields (text, select options, document and image uploads up to 5MB) and custom system prompts.
- 🌳 **Smart Chat Memory & Tree Branching**: Saves conversation history with tree branching. Editing an earlier message automatically updates the branch without losing previous context.
- 📎 **Document & Vision OCR Processing**: Extracts text from PDF, DOCX, and plain text/code files. Images are processed via Vision AI, and large documents automatically support targeted section searching.
- ⚠️ **Resilient Streaming & Error Handling**: Gracefully catches interrupted streams and saves error state so users can retry with one click.
- 🔗 **Flexible Chat Sharing**:
  - **Restricted (Default)**: Private to the conversation owner.
  - **Public**: Anyone with the link can view the conversation in read-only mode.
  - **Specific Users**: Only designated email addresses can access the chat.
- 🔑 **Google Sign-In & Email Authentication**:
  - One-click Google OAuth2 sign-in.
  - Traditional email and password signup.
  - Google users can optionally create a password anytime.
- 🛡️ **Bot Protection (reCAPTCHA v3)**: Protects login, registration, and password reset endpoints from automated bots.
- 🪙 **Token Usage Tracking**: Counts and records prompt and completion tokens for every message.
- 🔒 **Encrypted API Keys**: Users can add their own OpenAI or Gemini API keys, safely encrypted with AES-256.

---

## 🛠️ Tech Stack

| Tool                        | Purpose        | Why We Use It                                         |
| :-------------------------- | :------------- | :---------------------------------------------------- |
| **Node.js & Express.js 5**  | Web Server     | Fast, lightweight, and modern API framework           |
| **TypeScript**              | Language       | Type-safe code that catches bugs early                |
| **PostgreSQL & Prisma ORM** | Database       | Reliable data storage with type-safe schema and migrations |
| **OpenAI SDK**              | AI Engine      | Unified client for both OpenAI and Google Gemini APIs |
| **Passport.js**             | Authentication | Clean Google OAuth2 authentication                    |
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
│   │   ├── providers.prisma     # AI providers (OpenAI, Gemini)
│   │   ├── refreshToken.prisma  # JWT refresh tokens
│   │   ├── session.prisma       # Active user sessions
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
│   ├── services/                # Business logic (AI streaming, chat history, auth, tools)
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

### 1. Live Chat Streaming Flow

1. The frontend sends the user's prompt to `POST /conversation/generate-stream-content`.
2. The server loads recent conversation turns from the database so the AI remembers context.
3. The server calls the AI provider (OpenAI or Gemini) using streaming.
4. Words stream to the frontend in real time using Server-Sent Events (SSE).
5. When complete, the server saves the response and records token metrics in PostgreSQL.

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
4. **Isolated System Prompts**: Agent system prompts guide the AI behind the scenes and are never exposed in user chat logs or API responses.

### 4. File & Document Processing

- **Documents**: Extracts clean text from PDF, DOCX, and text/code files. Large files (>100k characters) generate an outline preview and let the AI search specific sections on demand.
- **Images**: Verified for safety (magic bytes and dimensions) before running Vision AI extraction.
- **Auto-Cleanup**: Files uploaded on aborted or failed requests are automatically cleaned up from disk.

### 5. Chat Sharing & Privacy

- `RESTRICTED` (default): Only the owner can view the chat.
- `PUBLIC`: Anyone with the link can view the conversation in read-only mode at `/shared/conversation/:id`.
- `SPECIFIC_USER`: Only designated email addresses can access the conversation.

---

## 📡 API Endpoints Summary

| Group             | Method & Route                               | Description                                                                |
| :---------------- | :------------------------------------------- | :------------------------------------------------------------------------- |
| **Auth**          | `POST /auth/register`                        | Register a new account (protected with reCAPTCHA)                          |
|                   | `POST /auth/login`                           | Log in with email and password                                             |
|                   | `POST /auth/logout`                          | Log out and clear cookies                                                  |
|                   | `GET /auth/google`                           | Initiate Google OAuth2 login                                               |
|                   | `GET /auth/google/callback`                  | Google OAuth2 redirect callback                                            |
|                   | `POST /auth/forgot-password`                 | Request password reset email                                               |
|                   | `POST /auth/reset-password`                  | Complete password reset with OTP                                           |
| **Conversations** | `POST /conversation/create`                  | Create a new conversation session                                          |
|                   | `POST /conversation/generate-stream-content` | Stream AI chat response (supports file attachments)                        |
|                   | `POST /conversation/retry-stream-content`    | Retry or regenerate an AI response                                         |
|                   | `GET /conversation/list`                     | List user's conversations                                                  |
|                   | `DELETE /conversation/:id`                   | Delete a conversation                                                      |
|                   | `POST /conversation/share`                   | Update sharing permissions (Restricted, Public, Specific)                   |
|                   | `GET /conversation/attachment/:id`           | Download or view attached file                                             |
| **Public Shared** | `GET /shared/conversation/:id`               | Read a publicly shared conversation                                        |
|                   | `GET /shared/attachment/:id`                 | View attachment from a shared conversation                                 |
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
| **API Tokens**    | `POST /token`                                | Save encrypted personal provider API key                                   |

---

## 📄 License

This project is licensed under the MIT License.
