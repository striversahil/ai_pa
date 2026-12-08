import { Hono, type Context } from "hono";
import type { AppEnv, Env } from "./env";
import { jsonError } from "./lib/http";
import { handleQueue, handleScheduled } from "./lib/queue";
import { nowIso } from "./lib/time";
import hrAuth from "./routes/hr-auth";
import hrAttendance from "./routes/hr-attendance";
import hrDevices from "./routes/hr-devices";
import hrEmployees from "./routes/hr-employees";
import hrQueue from "./routes/hr-queue";
import hrSite from "./routes/hr-site";
import employee from "./routes/employee";
import pair from "./routes/pair";
import punch from "./routes/punch";

const app = new Hono<AppEnv>();

function allowedOrigins(env: Env): string[] {
  return (env.ALLOWED_ORIGINS || "").split(",").map((value) => value.trim()).filter(Boolean);
}

function applyCors(c: Context<AppEnv>, origin: string) {
  c.header("Access-Control-Allow-Origin", origin);
  c.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  c.header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Device-Token");
  c.header("Access-Control-Max-Age", "86400");
  c.header("Vary", "Origin");
}

app.use("/api/*", async (c, next) => {
  const origin = c.req.header("origin");
  const allowed = allowedOrigins(c.env);
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Frame-Options", "DENY");
  if (origin && !allowed.includes(origin)) {
    return jsonError(c, 403, "origin_denied", "This origin is not allowed.");
  }
  if (c.req.method === "OPTIONS") {
    if (origin) applyCors(c, origin);
    return c.body(null, 204);
  }
  await next();
  if (origin && allowed.includes(origin)) applyCors(c, origin);
});

app.get("/api/health", async (c) => {
  try {
    await c.env.DB.prepare("SELECT 1").first();
    return c.json({ ok: true, service: "attendance-system-api", queue: "crm", time: nowIso() });
  } catch {
    return jsonError(c, 503, "db_unavailable", "Database is unavailable.");
  }
});

app.route("/api", hrAuth);
app.route("/api", hrEmployees);
app.route("/api", hrAttendance);
app.route("/api", hrSite);
app.route("/api", hrDevices);
app.route("/api", hrQueue);
app.route("/api", pair);
app.route("/api", employee);
app.route("/api", punch);

app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) return jsonError(c, 404, "not_found", "API route not found.");
  return c.json({ error: "Not found" }, 404);
});

app.onError((error, c) => {
  console.error("Unhandled attendance API error", error);
  const origin = c.req.header("origin");
  if (origin && allowedOrigins(c.env).includes(origin)) applyCors(c, origin);
  return jsonError(c, 500, "internal_error", "Something went wrong. Please try again.");
});

export default {
  fetch: app.fetch,
  queue: handleQueue,
  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(handleScheduled(env));
  },
} satisfies ExportedHandler<Env>;