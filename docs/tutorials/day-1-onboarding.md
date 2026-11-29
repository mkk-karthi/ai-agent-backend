# Day-1 Developer Onboarding (Backend)

This tutorial walks you through setting up the **MKK AI Agent Backend** (`ai-agent-backend`) on your local machine from scratch, seeding the database, verifying the API with Swagger UI, and running the test suite.

> **Separate Repositories:** The frontend lives in a separate repository (`ai-agent-frontend`). Once the backend is running on port `8000`, follow the [Frontend Day-1 Onboarding](../../../frontend/docs/tutorials/day-1-onboarding.md) to start the React UI on port `3000`.

---

## 1. Prerequisites

Ensure the following are installed and running locally:

- **Node.js**: v20+ (required for `AbortSignal.any` in `src/utils/ai-tools.ts`; `@types/node` v26 is used)
- **npm**: v10+
- **PostgreSQL**: v15+ (with a database created, e.g. `ai_agent`)
- **Redis**: v7+ running on `127.0.0.1:6379` (used for SSE streaming, rate limiting, auth caching, and OTP/refresh-token sessions)

Verify PostgreSQL and Redis are reachable:

```bash
psql --version
redis-cli ping   # Expected: PONG
```

---

## 2. Clone & Install Dependencies

```bash
git clone https://github.com/mkk-karthi/ai-agent-backend.git
cd ai-agent-backend
npm install
```

---

## 3. Configure Environment Variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Open `.env` and fill in the required values (validated at startup by `src/config/env.ts` using Zod):

| Variable | Example / Notes |
| --- | --- |
| `PORT` | `8000` (must match the frontend Vite proxy target) |
| `DATABASE_URL` | `postgresql://postgres:password@localhost:5432/ai_agent` |
| `REDIS_URL` | `redis://127.0.0.1:6379` |
| `ENABLE_CLUSTER` | Set `"false"` for single-process local debugging, `"true"` to test cluster IPC |
| `JWT_ACCESS_SECRET` | Random string, **minimum 32 characters** |
| `JWT_REFRESH_SECRET` | Random string, **minimum 32 characters** |
| `ENCRYPTION_KEY` | Random string, **minimum 32 characters** (used for AES-256-GCM provider API keys) |
| `FRONTEND_URL` | `http://localhost:3000` |
| `GOOGLE_CLIENT_ID` / `SECRET` / `CALLBACK_URL` | Required by `env.ts`; use Google Cloud Console OAuth credentials |
| `GITHUB_CLIENT_ID` / `SECRET` / `CALLBACK_URL` | Optional; enables GitHub OAuth2 when set |
| `MAIL_HOST` / `PORT` / `USERNAME` / `PASSWORD` / `FROM_ADDRESS` | SMTP credentials for email verification & password resets |
| `TAVILY_API_KEY` | Optional; web search falls back to Jina AI and DuckDuckGo if unset |
| `RECAPTCHA_SECRET_KEY` | Optional; leave empty in local dev to skip reCAPTCHA v3 enforcement |

Generate strong 32+ character secrets quickly with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## 4. Initialize the Database & Seed Data

Generate the Prisma client, apply migrations, and run both seeders:

```bash
# 1. Generate Prisma Client (@prisma/client)
npm run prisma:generate

# 2. Apply database migrations
npm run prisma:migrate

# 3. Seed default admin/user accounts and AI providers (OpenAI, Gemini, Groq)
npm run seed

# 4. Seed built-in "Job Search" tool and specialized agents
npm run seed:tools
```

> **Tip:** To inspect tables visually at any time, run `npm run prisma:studio`.

---

## 5. Start the Development Server

```bash
npm run dev
```

You should see Winston log output confirming Prisma connection, Redis connection, and Express listening on `http://localhost:8000`.

### Verify Everything Works

1. **Health Check** (verifies both PostgreSQL and Redis):
   ```bash
   curl http://localhost:8000/health
   ```
   Expected response: `200 OK` with PostgreSQL and Redis status.

2. **Interactive API Docs (Swagger UI)**:
   Open [http://localhost:8000/api-docs](http://localhost:8000/api-docs) in your browser (raw OpenAPI 3.1 JSON is at `/api-docs.json`).

3. **Public App Config**:
   ```bash
   curl http://localhost:8000/api/config
   ```
   Returns upload limits, allowed MIME types/extensions, and agent field limits used by the frontend.

---

## 6. Run Tests & Quality Checks

```bash
# Run Jest test suite (uses .env.test; runs sequentially with --runInBand)
npm test

# Type-check & compile TypeScript to dist/
npm run build

# Lint & check formatting
npm run lint
npm run format:check
```

---

## Next Steps

- Understand *why* the backend is built this way in [Architecture & Mental Models](../explanation/architecture-and-mental-models.md).
- Explore all modules, Prisma models, and `/api/*` endpoints in [Modules & API Reference](../reference/modules-and-api.md).
- Learn how to add providers, tools, or OpenAPI specs in [Common Developer Tasks](../how-to/common-dev-tasks.md).
