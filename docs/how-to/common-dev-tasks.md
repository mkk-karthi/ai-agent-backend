# Common Developer Tasks (Backend)

Step-by-step recipes for extending and maintaining the **MKK AI Agent Backend**.

---

## 1. Add a New OpenAI-Compatible AI Provider

Because `src/services/ai.service.ts` uses the `openai` SDK for all providers, any OpenAI-compatible provider (e.g., OpenAI, Gemini, Groq, OpenRouter) can be added without changing the streaming loop:

1. **Seed or insert the provider** in `prisma/seed.ts` (or via Admin Portal → Providers) with its `name`, `baseUrl`, `visionModel`, and encrypted `token` (`encrypt()` from `src/utils/cryptoUtils.ts`).
2. **Sync models** from the Admin Portal (`POST /api/provider/sync-model/:id`) or seed `Model` rows in PostgreSQL.
3. **Verify rolling quotas** (`maxHourlyTokens`, `maxDailyTokens`, `maxMonthlyTokens`) if the provider has tier limits.

---

## 2. Add a Built-in AI Tool (Function Calling)

Built-in tools live in `src/utils/ai-tools.ts` and are executed by `AiService`:

1. Define the OpenAI tool schema (`type: "function"`, `function: { name, description, parameters }`) in `src/utils/ai-tools.ts`.
2. Implement the async executor function using `AbortSignal.any([userSignal, AbortSignal.timeout(...)])` so stream cancellation aborts in-flight HTTP calls cleanly.
3. Register the tool dispatch case inside `src/services/ai.service.ts` so `ConversationToolCall` records both `toolRequest` and `toolResponse` (and sets `isError: true` on failure).

---

## 3. Create a Seeded Dynamic Agent

To ship a new pre-configured tool/agent (like the Job Search seeder):

1. Create a seeder in `prisma/seeders/` modeled on `prisma/seeders/jobSearchTool.seeder.ts`.
2. Upsert the parent `Tool`, then upsert each `Agent` (`systemPrompt`, `temperature`, `maxTokens`) and its `AgentField` rows (max `appConfig.agent.maxDynamicFields = 5`).
3. Run your seeder with `npx tsx prisma/seeders/<your-seeder>.ts` (or wire it into `package.json`).

---

## 4. Update the Prisma Schema

Prisma uses multi-file schemas under `prisma/models/`:

1. Edit or add a `.prisma` file in `prisma/models/`.
2. Regenerate the client and create a migration:
   ```bash
   npm run prisma:generate
   npm run prisma:migrate
   ```
3. If you added or changed an `AgentFieldType` or enum exposed to the frontend, verify `src/config/app.config.ts` and `GET /api/config`.

---

## 5. Update OpenAPI 3.1 / Swagger Specs

API documentation is modularized under `src/docs/`:

1. Update or add path definitions in `src/docs/paths/<domain>.paths.json`.
2. Add any new request/response schemas in `src/docs/components/schemas.json`.
3. Validate the merged OpenAPI 3.1 spec by running:
   ```bash
   npx jest tests/docs/swagger.test.ts
   ```
4. Inspect the live UI at `http://localhost:8000/api-docs`.

---

## 6. Run & Debug Tests

Tests run against `.env.test` using Jest with `--runInBand`:

```bash
# Migrate & seed test database
npm run test:db:migrate

# Run all tests
npm test

# Run a single test file
npx jest tests/auth/login.test.ts
```

> **Tip:** Set `ENABLE_CLUSTER="false"` in `.env` when attaching a Node.js debugger (`--inspect`) to `src/server.ts`.
