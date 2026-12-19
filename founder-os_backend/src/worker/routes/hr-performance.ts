// routes/hr-performance.ts — employee performance + delegation view for the
// employee card. Read-only, HR-scope gated through access().
import type { Hono } from "hono";
import { type Bindings } from "../context";
import { access, errorResponse } from "./hr-route-shared";
import { memberPerformance } from "../../automations/human-resources/performance";

export function registerHrPerformanceRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get("/api/human-resources/members/:id/performance", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      return c.json(await memberPerformance(c.req.param("id") ?? "", c.req.query("month")));
    } catch (e) { return errorResponse(c, e); }
  });
}
