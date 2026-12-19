import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { authenticateApiKey, hasScope } from "../api-keys";
import { ApiError, apiError, apiFromError } from "../api-http";
import { execute, one } from "../db";
import { ScheduleError } from "../scheduler/types";
import { emailRoutes } from "./handlers-email";
import { inboxRoutes } from "./handlers-inbox";
import { leadRoutes } from "./handlers-leads";
import { scheduleRoutes } from "./handlers-schedules";
import { sourceRoutes } from "./handlers-sources";
import { systemRoutes } from "./handlers-system";
import { whatsappRoutes } from "./handlers-whatsapp";
import { whatsappMarketingRoutes } from "./handlers-whatsapp-marketing";
import type { ApiContext, ApiRouteDef } from "./types";

export const API_ROUTES: ApiRouteDef[] = [
  ...systemRoutes,
  ...leadRoutes,
  ...inboxRoutes,
  ...whatsappRoutes,
  ...whatsappMarketingRoutes,
  ...sourceRoutes,
  ...emailRoutes,
  ...scheduleRoutes,
];

function matchRoute(
  method: string,
  segments: string[]
): { route: ApiRouteDef; params: Record<string, string> } | null {
  for (const route of API_ROUTES) {
    if (route.method !== method) continue;
    const pattern = route.path.split("/").filter(Boolean);
    if (pattern.length !== segments.length) continue;
    const params: Record<string, string> = {};
    let matched = true;
    for (let index = 0; index < pattern.length; index += 1) {
      const part = pattern[index];
      if (part.startsWith(":")) {
        params[part.slice(1)] = segments[index];
      } else if (part !== segments[index]) {
        matched = false;
        break;
      }
    }
    if (matched) return { route, params };
  }
  return null;
}

async function parseBody(request: Request, method: string): Promise<Record<string, unknown>> {
  if (method === "GET" || method === "DELETE") return {};
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("multipart/form-data")) return {};
  let text = "";
  try {
    text = await request.clone().text();
  } catch {
    return {};
  }
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new ApiError("Request body must be a JSON object.", 400, "INVALID_BODY");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("Request body is not valid JSON.", 400, "INVALID_JSON");
  }
}

function plainErrorResponse(error: unknown): NextResponse {
  const message = error instanceof Error ? error.message : "Unexpected server error";
  if (/D1|database|no such table|SQLITE|binding|cloudflare/i.test(message)) {
    console.error("[api-v1] server error", error);
    return apiError(message, 500, "INTERNAL_ERROR");
  }
  return apiError(message, 400, "BAD_REQUEST");
}

function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Idempotency-Key, X-API-Key",
    "Access-Control-Max-Age": "86400",
  };
}

export async function handleApiV1(request: Request, rawSegments: string[]): Promise<NextResponse> {
  const method = request.method.toUpperCase();
  if (method === "OPTIONS") {
    return new NextResponse(null, { status: 204, headers: corsHeaders() });
  }
  const segments = rawSegments.map((item) => decodeURIComponent(item)).filter(Boolean);
  const match = matchRoute(method, segments);
  if (!match) return apiError("Endpoint not found.", 404, "NOT_FOUND");
  const url = new URL(request.url);
  const idempotencyKey = request.headers.get("idempotency-key")?.trim() || "";
  const pathKey = url.pathname;
  try {
    let key = null;
    if (match.route.scope !== "public") {
      key = await authenticateApiKey(request);
      if (!key) return apiError("Send a valid API key as Authorization: Bearer <key>.", 401, "UNAUTHORIZED");
      if (!hasScope(key, match.route.scope)) {
        return apiError("This API key does not have the " + match.route.scope + " scope.", 403, "FORBIDDEN_SCOPE");
      }
    }
    if (idempotencyKey && method !== "GET") {
      const existing = await one<{ response_status: number; response_body: string }>(
        "SELECT response_status, response_body FROM api_idempotency WHERE key = $1 AND method = $2 AND path = $3",
        [idempotencyKey, method, pathKey]
      );
      if (existing) {
        return new NextResponse(existing.response_body, {
          status: existing.response_status,
          headers: { "content-type": "application/json", "idempotent-replayed": "true", ...corsHeaders() },
        });
      }
    }
    const body = await parseBody(request, method);
    const ctx: ApiContext = {
      request,
      url,
      method,
      params: match.params,
      query: url.searchParams,
      body,
      key,
      origin: url.origin,
    };
    const response = await match.route.handler(ctx);
    for (const [header, value] of Object.entries(corsHeaders())) response.headers.set(header, value);
    if (idempotencyKey && method !== "GET" && response.status < 500) {
      const text = await response.clone().text();
      await execute(
        `INSERT OR IGNORE INTO api_idempotency (id, key, method, path, response_status, response_body)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [randomUUID(), idempotencyKey, method, pathKey, response.status, text]
      );
    }
    return response;
  } catch (error) {
    if (error instanceof ApiError) return apiFromError(error);
    if (error instanceof ScheduleError) return apiError(error.message, error.status, error.code);
    if (error && typeof error === "object" && "httpStatus" in error) return apiFromError(error);
    return plainErrorResponse(error);
  }
}
