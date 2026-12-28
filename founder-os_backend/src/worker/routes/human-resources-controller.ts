// routes/human-resources-controller.ts — HR owns the lists that used to be
// free text: employee document types, expense categories, asset types.
// Worker-only.
import type { Hono } from "hono";
import { notifyLive, LiveEvent, type Bindings } from "../context";
import { access, actorLabel, errorResponse } from "./hr-route-shared";
import { readBody } from "../http";
import {
  createLookup, deleteLookup, inventoryCategoryCounts, listLookups, updateLookup,
} from "../../automations/human-resources/lookups";
import { isLookupKind } from "../../automations/human-resources/lookups-parse";
import {
  archiveLeaveType, createLeaveType, listLeaveTypes, updateLeaveType,
} from "../../automations/human-resources/leave-types";
import {
  applyAllowanceResync, previewAllowanceResync,
} from "../../automations/human-resources/policy-resync";

/**
 * Rows in a Controller list. Inventory categories are counted (the board shows
 * "N items" and delete needs the number); expense categories carry their live
 * expense count so the historian list reads like the other sections.
 */
async function itemCountFor(kind: string, id: string): Promise<number> {
  if (kind !== "inventory-categories") return 0;
  const counts = await inventoryCategoryCounts();
  return counts.get(String(id)) ?? 0;
}

export function registerHumanResourcesControllerRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get("/api/human-resources/controller", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      return c.json(await listLookups());
    } catch (e) { return errorResponse(c, e); }
  });

  app.post("/api/human-resources/controller/:kind", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: "Only HR/root users can edit the controller" }, 403);
    const kind = c.req.param("kind") ?? "";
    if (!isLookupKind(kind)) return c.json({ error: "unknown controller list" }, 404);
    const body = await readBody(c);
    try {
      const row = await createLookup(kind, body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ...row, usageCount: await itemCountFor(kind, String((row as any)?.id ?? "")) }, 201);
    } catch (e) { return errorResponse(c, e); }
  });

  app.patch("/api/human-resources/controller/:kind/:id", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: "Only HR/root users can edit the controller" }, 403);
    const kind = c.req.param("kind") ?? "";
    if (!isLookupKind(kind)) return c.json({ error: "unknown controller list" }, 404);
    const body = await readBody(c);
    try {
      const id = c.req.param("id") ?? "";
      const row = await updateLookup(kind, id, body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ...row, usageCount: await itemCountFor(kind, id) });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Leave types (migration 0283): HR Controller owns the list ───────────
  app.get("/api/human-resources/leave-types", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      return c.json({ leaveTypes: await listLeaveTypes() });
    } catch (e) { return errorResponse(c, e); }
  });

  app.post("/api/human-resources/leave-types", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: "Only HR/root users can edit leave types" }, 403);
    const body = await readBody(c);
    try {
      const row = await createLeaveType(body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row, 201);
    } catch (e) { return errorResponse(c, e); }
  });

  app.patch("/api/human-resources/leave-types/:id", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: "Only HR/root users can edit leave types" }, 403);
    const body = await readBody(c);
    try {
      const row = await updateLeaveType(c.req.param("id") ?? "", body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete("/api/human-resources/leave-types/:id", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: "Only HR/root users can edit leave types" }, 403);
    try {
      const row = await archiveLeaveType(c.req.param("id") ?? "", actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Controller option: re-sync approved leave paidDays to the policy ────
  app.get("/api/human-resources/policy/resync", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      return c.json(await previewAllowanceResync(c.req.query("month")));
    } catch (e) { return errorResponse(c, e); }
  });

  app.post("/api/human-resources/policy/resync", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: "Only HR/root users can re-sync leave allowances" }, 403);
    const body = await readBody(c);
    try {
      const out = await applyAllowanceResync(body?.month, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(out);
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete("/api/human-resources/controller/:kind/:id", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: "Only HR/root users can edit the controller" }, 403);
    const kind = c.req.param("kind") ?? "";
    if (!isLookupKind(kind)) return c.json({ error: "unknown controller list" }, 404);
    try {
      // Document requirements + inventory categories are deleted for real (the
      // category re-homes its items to ?moveTo= first); other lists archive.
      const row = await deleteLookup(
        kind, c.req.param("id") ?? "", actorLabel(a.me), { moveTo: c.req.query("moveTo") ?? null },
      );
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });
}
