import express from "express";
import request from "supertest";
import { buildOpenApiSpec, setupSwagger } from "../../src/docs";

const collectRefs = (node: unknown, refs = new Set<string>()): Set<string> => {
  if (!node || typeof node !== "object") return refs;
  if ("$ref" in node && typeof (node as { $ref?: unknown }).$ref === "string") {
    refs.add((node as { $ref: string }).$ref);
  }
  for (const value of Object.values(node)) {
    collectRefs(value, refs);
  }
  return refs;
};

describe("Swagger / OpenAPI 3.1 Integration", () => {
  const app = express();
  setupSwagger(app);

  it("assembles a valid OpenAPI 3.1 spec with zero broken $refs", () => {
    const spec = buildOpenApiSpec() as Record<string, unknown>;

    expect(spec.openapi).toBe("3.1.0");
    expect(spec.paths).toBeDefined();
    expect(spec.components).toBeDefined();

    const refs = collectRefs(spec);
    expect(refs.size).toBeGreaterThan(0);

    for (const ref of refs) {
      const segments = ref.replace(/^#\//, "").split("/");
      let current: unknown = spec;
      for (const segment of segments) {
        current =
          current && typeof current === "object"
            ? (current as Record<string, unknown>)[segment]
            : undefined;
      }
      expect(current).toBeDefined();
    }
  });

  it("serves raw OpenAPI JSON at GET /api-docs.json", async () => {
    const res = await request(app).get("/api-docs.json");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("application/json");
    expect(res.body.openapi).toBe("3.1.0");
    expect(res.body.paths["/health"]).toBeDefined();
    expect(res.body.paths["/api/auth/login"]).toBeDefined();
  });

  it("serves Swagger UI at GET /api-docs/", async () => {
    const res = await request(app).get("/api-docs/");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.text).toContain("swagger-ui");
  });
});
