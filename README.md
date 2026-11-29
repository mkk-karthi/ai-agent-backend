# MKK AI Agent - Backend

A fast, scalable backend API server for the **MKK AI Agent** platform. Built with **Node.js 20+**, **Express.js v5**, **TypeScript**, **Prisma ORM**, **PostgreSQL**, and **Redis**.

It powers user authentication (JWT + Google/GitHub OAuth2), resilient SSE streaming via Redis Pub/Sub and Node.js Cluster IPC, multimodal file & Vision OCR parsing, dynamic AI Tools/Agents, and unified OpenAI-compatible AI completions (OpenAI, Google Gemini, Groq) with autonomous web search.

---

## 🔗 Project Links & Documentation

- **Backend (This Repository)**: [https://github.com/mkk-karthi/ai-agent-backend](https://github.com/mkk-karthi/ai-agent-backend)
- **Frontend Repository**: [https://github.com/mkk-karthi/ai-agent-frontend](https://github.com/mkk-karthi/ai-agent-frontend)
- **Interactive API Docs (Local)**: `http://localhost:8000/api-docs` (OpenAPI 3.1 JSON at `/api-docs.json`)

### 📚 Technical Documentation (Diátaxis)

| Quadrant | Document | Purpose |
| --- | --- | --- |
| **Tutorial** | [Day-1 Developer Onboarding](docs/tutorials/day-1-onboarding.md) | Step-by-step local setup, PostgreSQL + Redis, Prisma migrations/seeders, and tests |
| **Explanation** | [Architecture & Mental Models](docs/explanation/architecture-and-mental-models.md) | System design, the "why" behind Redis Pub/Sub, OpenAI SDK unification, & Mermaid E2E diagrams |
| **Reference** | [Modules, Data Model & API Reference](docs/reference/modules-and-api.md) | Repository layout, module dependencies, Prisma models, and `/api/*` endpoint catalog |
| **How-To** | [Common Developer Tasks](docs/how-to/common-dev-tasks.md) | Adding providers, AI tools, seeded agents, Prisma migrations, and OpenAPI specs |
| **History** | [CHANGELOG.md](CHANGELOG.md) | Full release/commit history derived from git |

---

## 📸 Screenshots

### 💬 User Experience

| Live Chat & File Processing | Clean New Chat Interface |
| --- | --- |
| ![Conversation & File Processing](docs/images/chat-interface.png) | ![New Chat Interface](docs/images/user-new-chat.png) |

| AI Tools & Agents Directory | Agent Execution with Dynamic Inputs |
| --- | --- |
| ![AI Tools Directory](docs/images/user-tools.jpg) | ![Agent Execution](docs/images/user-agent-dialog.jpg) |

### 📊 Admin Portal

| Real-Time Analytics Dashboard | Tools & Agents Management |
| --- | --- |
| ![Admin Dashboard](docs/images/dashboard.png) | ![Tools & Agents Management](docs/images/admin-tools.png) |

| Dynamic Agent Builder | AI Providers & Model Discovery | User Directory & Access Control |
| --- | --- | --- |
| ![Agent Configuration](docs/images/admin-agent-form.jpg) | ![AI Providers & Models](docs/images/admin-providers.png) | ![Users Management](docs/images/admin-users.png) |

---

## ✨ Features at a Glance

- ⚡ **Resilient SSE Streaming**: Redis Pub/Sub + Node.js Cluster IPC for token-by-token streaming, mid-stream replay, and cross-worker cancellation.
- 🤖 **Unified Multi-Provider AI Engine**: Single `openai` SDK client for **OpenAI**, **Google Gemini**, and **Groq**, with AES-256-GCM encrypted keys and rolling hourly/daily/monthly token quotas.
- 🌐 **Autonomous Web & Document Search**: Up to 10 tool-calling rounds per turn with Tavily → Jina AI → DuckDuckGo fallback and section-level attachment search.
- 🧰 **AI Tools & Dynamic Agents**: Admin-configured agents with isolated `systemPrompt`, `temperature`, `maxTokens`, and up to 5 dynamic `AgentField` inputs.
- 📎 **Multimodal File & Vision OCR Parsing**: Native parsing for PDF (including embedded JPEG extraction), DOCX, Excel (`.xlsx`, `.xls`), text/code, and images.
- 🌳 **Non-Destructive Branching & Sharing**: Edit/retry turns preserve history via `INACTIVE` soft-branches; share chats as `RESTRICTED`, `PUBLIC`, or `SPECIFIC_USER`.
- 🔐 **Auth, OAuth2 & Security**: JWT access + Redis-backed refresh token rotation, Google & GitHub OAuth2, reCAPTCHA v3, Helmet, and Redis-backed rate limiting.
- 📖 **OpenAPI 3.1 & Swagger UI**: Modular spec under `src/docs/` served at `/api-docs`.

---

## 🛠️ Tech Stack

- **Runtime & Framework**: Node.js 20+, Express.js v5, TypeScript 5.9
- **Database & Cache**: PostgreSQL (`@prisma/client` + `@prisma/adapter-pg`), Redis (`ioredis`)
- **AI & Parsing**: `openai` SDK, `pdfjs-dist`, `mammoth`, `xlsx`, `multer`
- **Auth & Security**: `passport` (Google & GitHub), `jsonwebtoken`, `bcrypt`, `helmet`, `express-rate-limit` (`rate-limit-redis`), `zod`
- **Docs, Logging & Tests**: `swagger-ui-express` (OpenAPI 3.1), `winston` + `winston-daily-rotate-file`, `jest`

---

## 🚀 Quick Start

> For full setup details, environment variables, and troubleshooting, see [Day-1 Developer Onboarding](docs/tutorials/day-1-onboarding.md).

```bash
cp .env.example .env
npm install
npm run prisma:generate
npm run prisma:migrate
npm run seed
npm run seed:tools
npm run dev
```

Verify the server at `http://localhost:8000/health` and Swagger UI at `http://localhost:8000/api-docs`.

---

## 📄 License

This project is licensed under the MIT License.
