// routes/hr-utility.ts — HR Utility tab: contact directory + daily cleaning
// checklist. HR-scope gated through access(); task CRUD needs canManage, any
// HR viewer may tick the daily checklist.
import type { Hono } from "hono";
import { notifyLive, LiveEvent, type Bindings } from "../context";
import { readBody } from "../http";
import { access, actorLabel, errorResponse } from "./hr-route-shared";
import {
  createCleaningTask, createUtilityContact, deleteCleaningTask, deleteUtilityContact,
  listCleaningChecklist, listUtilityContacts, setCleaningMark, updateCleaningTask,
  updateUtilityContact,
} from "../../automations/human-resources/utility";

export function registerHrUtilityRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ── Contact details ─────────────────────────────────────────────────────
  app.get("/api/human-resources/utility/contacts", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      return c.json({ contacts: await listUtilityContacts() });
    } catch (e) { return errorResponse(c, e); }
  });

  app.post("/api/human-resources/utility/contacts", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: "Only HR/root users can add utility contacts" }, 403);
    const body = await readBody(c);
    try {
      const row = await createUtilityContact(body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row, 201);
    } catch (e) { return errorResponse(c, e); }
  });

  app.patch("/api/human-resources/utility/contacts/:id", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: "Only HR/root users can edit utility contacts" }, 403);
    const body = await readBody(c);
    try {
      const row = await updateUtilityContact(c.req.param("id") ?? "", body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete("/api/human-resources/utility/contacts/:id", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: "Only HR/root users can remove utility contacts" }, 403);
    try {
      await deleteUtilityContact(c.req.param("id") ?? "", actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Cleaning checklist (one recurring list, ticked per day) ─────────────
  app.get("/api/human-resources/utility/cleaning", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      return c.json(await listCleaningChecklist(c.req.query("date")));
    } catch (e) { return errorResponse(c, e); }
  });

  app.post("/api/human-resources/utility/cleaning/tasks", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: "Only HR/root users can add checklist tasks" }, 403);
    const body = await readBody(c);
    try {
      const row = await createCleaningTask(body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row, 201);
    } catch (e) { return errorResponse(c, e); }
  });

  app.patch("/api/human-resources/utility/cleaning/tasks/:id", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: "Only HR/root users can edit checklist tasks" }, 403);
    const body = await readBody(c);
    try {
      const row = await updateCleaningTask(c.req.param("id") ?? "", body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete("/api/human-resources/utility/cleaning/tasks/:id", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: "Only HR/root users can remove checklist tasks" }, 403);
    try {
      await deleteCleaningTask(c.req.param("id") ?? "", actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // Tick / untick one task for one date. Any HR viewer may mark progress.
  app.put("/api/human-resources/utility/cleaning/marks", async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const row = await setCleaningMark(body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });
}
