import fs from "fs";
import path from "path";
import type { Express } from "express";
import swaggerUi from "swagger-ui-express";
import { env } from "../config/env";

type JsonObject = Record<string, unknown>;

const getDocsRoot = (): string =>
  fs.existsSync(path.join(__dirname, "openapi.base.json"))
    ? __dirname
    : path.join(process.cwd(), "src", "docs");

const readJsonFile = <T extends JsonObject>(filePath: string): T =>
  JSON.parse(fs.readFileSync(filePath, "utf-8")) as T;

const loadJsonDirectory = (dirPath: string): JsonObject => {
  if (!fs.existsSync(dirPath)) return {};

  const files = fs
    .readdirSync(dirPath)
    .filter((file) => file.endsWith(".json"))
    .sort();

  const merged: Record<string, JsonObject> = {};

  for (const file of files) {
    const content = readJsonFile<Record<string, JsonObject>>(path.join(dirPath, file));
    for (const [routePath, methods] of Object.entries(content)) {
      const existing = merged[routePath] ?? {};
      for (const method of Object.keys(methods)) {
        if (method in existing) {
          throw new Error(`Duplicate OpenAPI operation "${method.toUpperCase()} ${routePath}" in ${file}`);
        }
      }
      merged[routePath] = { ...existing, ...methods };
    }
  }

  return merged;
};

/**
 * Assembles the modular OpenAPI 3.1 specification from JSON files in `src/docs/`.
 */
export const buildOpenApiSpec = (): JsonObject => {
  const docsRoot = getDocsRoot();
  const baseSpec = readJsonFile<JsonObject>(path.join(docsRoot, "openapi.base.json"));

  const baseComponents = (baseSpec.components as JsonObject | undefined) ?? {};
  const schemas = readJsonFile<JsonObject>(path.join(docsRoot, "components", "schemas.json"));
  const responses = readJsonFile<JsonObject>(path.join(docsRoot, "components", "responses.json"));
  const parameters = readJsonFile<JsonObject>(path.join(docsRoot, "components", "parameters.json"));

  const paths = loadJsonDirectory(path.join(docsRoot, "paths"));

  const servers = Array.isArray(baseSpec.servers)
    ? baseSpec.servers.map((server, idx) =>
        idx === 1 && server && typeof server === "object"
          ? { ...(server as JsonObject), url: `http://localhost:${env.PORT}` }
          : server,
      )
    : [];

  return {
    ...baseSpec,
    servers,
    paths,
    components: {
      ...baseComponents,
      schemas,
      responses,
      parameters,
    },
  };
};

/**
 * Mounts Swagger UI (`/api-docs`) and raw OpenAPI JSON (`/api-docs.json`) on Express.
 */
export const setupSwagger = (app: Express): void => {
  const openApiSpec = buildOpenApiSpec();

  app.get("/api-docs.json", (_req, res) => {
    res.json(openApiSpec);
  });

  app.use(
    "/api-docs",
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec, {
      customSiteTitle: "MKK AI Agent API Docs",
      swaggerOptions: {
        persistAuthorization: true,
        displayRequestDuration: true,
        filter: true,
        validatorUrl: null,
      },
    }),
  );
};
