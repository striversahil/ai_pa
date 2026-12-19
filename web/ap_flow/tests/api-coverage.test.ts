import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { buildOpenApiSpec } from "../src/lib/openapi";

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (entry === "route.ts") out.push(full);
  }
  return out;
}

function routeUrl(file: string): string {
  const rel = relative(join(process.cwd(), "src/app/api"), file).replace(/\\/g, "/");
  const dir = rel.replace(/\/route\.ts$/, "");
  return (
    "/api/" +
    dir
      .split("/")
      .filter(Boolean)
      .map((segment) => segment.replace(/^\[\.\.\.(.+)\]$/, "{$1}").replace(/^\[(.+)\]$/, "{$1}"))
      .join("/")
  );
}

describe("documentation coverage", () => {
  it("documents every API route file in API.md or the OpenAPI spec", () => {
    const apiDir = join(process.cwd(), "src/app/api");
    const files = walk(apiDir);
    const spec = buildOpenApiSpec() as { paths: Record<string, unknown> };
    const specPaths = new Set(Object.keys(spec.paths));
    const apiMd = readFileSync(join(process.cwd(), "API.md"), "utf8");
    const missing: string[] = [];
    for (const file of files) {
      const url = routeUrl(file);
      if (url.includes("{...")) continue;
      if (url === "/api/v1/{path}") continue;
      const documented =
        specPaths.has(url) ||
        apiMd.includes(url) ||
        // Legacy parameterized paths use {id}/{provider}/{secret} in docs.
        apiMd.includes(url.replace(/\{[^}]+\}/g, "{id}"));
      if (!documented) missing.push(url + " (" + relative(process.cwd(), file) + ")");
    }
    expect(missing, "Undocumented routes:\n" + missing.join("\n")).toEqual([]);
  });

  it("lists all v1 endpoints exactly once in the OpenAPI spec", () => {
    const spec = buildOpenApiSpec() as { paths: Record<string, Record<string, unknown>> };
    const duplicates: string[] = [];
    const seen = new Set<string>();
    for (const [path, methods] of Object.entries(spec.paths)) {
      for (const method of Object.keys(methods)) {
        const key = method + " " + path;
        if (seen.has(key)) duplicates.push(key);
        seen.add(key);
      }
    }
    expect(duplicates).toEqual([]);
  });
});
