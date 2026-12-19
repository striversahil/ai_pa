import { randomUUID } from "node:crypto";
import { q, one } from "./db";
import { getMediaAsset, mediaBytes } from "./media";
import { getMetaSettings } from "./settings";
import {
  createMetaTemplate,
  downloadPublicMedia,
  fetchMetaTemplates,
  uploadTemplateSample,
} from "./meta";
import {
  buildCreatePayload,
  templateFromRecord,
  validateTemplateInput,
  type TemplateInput,
} from "./template-payload";
import type { TemplateEvent, TemplateRecord } from "./types";
import { emitWebhookEvent } from "./webhook-events";

export async function listTemplates(status?: string): Promise<TemplateRecord[]> {
  const result = status && status !== "ALL"
    ? await q<TemplateRecord>("SELECT * FROM templates WHERE status = $1 ORDER BY updated_at DESC", [status])
    : await q<TemplateRecord>("SELECT * FROM templates ORDER BY updated_at DESC");
  return result.rows;
}

export async function getTemplate(id: string): Promise<TemplateRecord | null> {
  return one<TemplateRecord>("SELECT * FROM templates WHERE id = $1", [id]);
}

export async function getTemplateByName(name: string, language?: string | null): Promise<TemplateRecord | null> {
  if (language) {
    return one<TemplateRecord>(
      "SELECT * FROM templates WHERE name = $1 AND language = $2 ORDER BY updated_at DESC LIMIT 1",
      [name, language]
    );
  }
  return one<TemplateRecord>(
    "SELECT * FROM templates WHERE name = $1 ORDER BY updated_at DESC LIMIT 1",
    [name]
  );
}

export async function getTemplateEvents(id: string): Promise<TemplateEvent[]> {
  const result = await q<TemplateEvent>(
    "SELECT * FROM template_events WHERE template_id = $1 ORDER BY created_at DESC",
    [id]
  );
  return result.rows;
}

export async function getTemplateCounts(): Promise<Record<string, number>> {
  const result = await q<{ status: string; count: number }>(
    "SELECT status, COUNT(*) AS count FROM templates GROUP BY status"
  );
  const counts: Record<string, number> = { ALL: 0 };
  for (const row of result.rows) {
    counts[row.status] = row.count;
    counts.ALL += row.count;
  }
  return counts;
}

function assertValid(input: TemplateInput): void {
  const errors = validateTemplateInput(input);
  if (errors.length > 0) {
    throw new Error(errors.join(" "));
  }
}

export async function createTemplate(input: TemplateInput, submit: boolean): Promise<TemplateRecord> {
  assertValid(input);
  const duplicate = await one<{ id: string }>(
    "SELECT id FROM templates WHERE name = $1 AND language = $2",
    [input.name, input.language]
  );
  if (duplicate) {
    throw new Error("A template with this name and language already exists. Duplicate it or choose another name.");
  }
  const id = randomUUID();
  await q(
    "INSERT INTO templates (id, name, language, category, header_type, header_text, header_media_url, body_text, footer_text, buttons, samples, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'DRAFT')",
    [
      id,
      input.name,
      input.language,
      input.category,
      input.header_type,
      input.header_text || null,
      input.header_media_url || null,
      input.body_text,
      input.footer_text || null,
      JSON.stringify(input.buttons),
      JSON.stringify(input.samples),
    ]
  );
  await q(
    "INSERT INTO template_events (id, template_id, status, note) VALUES ($1,$2,'DRAFT','Draft created')",
    [randomUUID(), id]
  );
  if (submit) return submitTemplate(id);
  const created = await getTemplate(id);
  if (!created) throw new Error("Template could not be created.");
  return created;
}

export async function updateTemplate(id: string, input: TemplateInput): Promise<TemplateRecord> {
  const current = await getTemplate(id);
  if (!current) throw new Error("Template not found.");
  if (current.status !== "DRAFT") {
    throw new Error("Only drafts can be edited. Duplicate a submitted template to make changes.");
  }
  assertValid(input);
  const duplicate = await one<{ id: string }>(
    "SELECT id FROM templates WHERE name = $1 AND language = $2 AND id <> $3",
    [input.name, input.language, id]
  );
  if (duplicate) throw new Error("Another template already uses this name and language.");
  await q(
    "UPDATE templates SET name = $2, language = $3, category = $4, header_type = $5, header_text = $6, header_media_url = $7, body_text = $8, footer_text = $9, buttons = $10, samples = $11, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
    [
      id,
      input.name,
      input.language,
      input.category,
      input.header_type,
      input.header_text || null,
      input.header_media_url || null,
      input.body_text,
      input.footer_text || null,
      JSON.stringify(input.buttons),
      JSON.stringify(input.samples),
    ]
  );
  const updated = await getTemplate(id);
  if (!updated) throw new Error("Template could not be updated.");
  return updated;
}

function localMediaId(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const path = new URL(value).pathname;
    return /^\/api\/media\/([0-9a-f-]{36})\/?$/i.exec(path)?.[1] || null;
  } catch {
    return null;
  }
}

export async function submitTemplate(id: string): Promise<TemplateRecord> {
  const template = await getTemplate(id);
  if (!template) throw new Error("Template not found.");
  if (template.status !== "DRAFT") {
    throw new Error("Only draft templates can be submitted for review.");
  }
  const input = templateFromRecord(template);
  assertValid(input);
  const config = await getMetaSettings();
  let handle: string | undefined;
  if (["IMAGE", "VIDEO", "DOCUMENT"].includes(template.header_type)) {
    if (!input.header_media_url) throw new Error("Attach a media sample for this header.");
    const storedId = localMediaId(input.header_media_url);
    if (storedId) {
      const stored = await getMediaAsset(storedId);
      const storedBytes = stored ? mediaBytes(stored.data) : null;
      if (!stored || !storedBytes) {
        throw new Error("The attached media sample is missing. Replace it and submit again.");
      }
      handle = await uploadTemplateSample(
        config,
        Buffer.from(storedBytes),
        stored.mime,
        stored.filename
      );
    } else {
      const media = await downloadPublicMedia(input.header_media_url);
      handle = await uploadTemplateSample(config, media.bytes, media.mime, media.filename);
    }
  }
  const payload = buildCreatePayload(input, handle);
  const result = await createMetaTemplate(config, payload);
  await q(
    "UPDATE templates SET status = 'PENDING', meta_id = $2, submitted_at = CURRENT_TIMESTAMP, rejection_reason = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
    [id, result.id]
  );
  await q(
    "INSERT INTO template_events (id, template_id, status, note) VALUES ($1,$2,'PENDING',$3)",
    [randomUUID(), id, "Submitted to Meta for review"]
  );
  const updated = await getTemplate(id);
  if (!updated) throw new Error("Template could not be submitted.");
  await emitWebhookEvent("template.status_changed", {
    template_id: updated.id,
    meta_id: updated.meta_id,
    name: updated.name,
    language: updated.language,
    status: updated.status,
  });
  return updated;
}

export async function duplicateTemplate(id: string): Promise<TemplateRecord> {
  const current = await getTemplate(id);
  if (!current) throw new Error("Template not found.");
  let name = (current.name + "_copy").slice(0, 500);
  let suffix = 1;
  while (await one<{ id: string }>("SELECT id FROM templates WHERE name = $1 AND language = $2", [name, current.language])) {
    suffix += 1;
    name = (current.name + "_copy_" + suffix).slice(0, 500);
  }
  const newId = randomUUID();
  await q(
    "INSERT INTO templates (id, name, language, category, header_type, header_text, header_media_url, body_text, footer_text, buttons, samples, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'DRAFT')",
    [
      newId,
      name,
      current.language,
      current.category,
      current.header_type,
      current.header_text,
      current.header_media_url,
      current.body_text,
      current.footer_text,
      JSON.stringify(current.buttons || []),
      JSON.stringify(current.samples || {}),
    ]
  );
  await q(
    "INSERT INTO template_events (id, template_id, status, note) VALUES ($1,$2,'DRAFT',$3)",
    [randomUUID(), newId, "Duplicated from " + current.name]
  );
  const created = await getTemplate(newId);
  if (!created) throw new Error("Template could not be duplicated.");
  return created;
}

export async function syncTemplates(): Promise<{ synced: number; matched: number }> {
  const config = await getMetaSettings();
  const remote = await fetchMetaTemplates(config);
  let synced = 0;
  let matched = 0;
  for (const item of remote) {
    const local = await one<{ id: string }>("SELECT id FROM templates WHERE meta_id = $1", [item.id]);
    if (!local) continue;
    matched += 1;
    await q(
      "UPDATE templates SET name = $2, status = $3, category = COALESCE($4, category), language = COALESCE($5, language), rejection_reason = $6, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
      [local.id, item.name, item.status, item.category || null, item.language || null, item.rejected_reason || null]
    );
    synced += 1;
  }
  return { synced, matched };
}

export async function applyTemplateWebhook(
  metaId: string,
  status: string,
  reason: string | null
): Promise<void> {
  const result = await q<{ id: string }>(
    "UPDATE templates SET status = $1, rejection_reason = $2, updated_at = CURRENT_TIMESTAMP WHERE meta_id = $3 RETURNING id",
    [status, reason, metaId]
  );
  for (const row of result.rows) {
    await q(
      "INSERT INTO template_events (id, template_id, status, note) VALUES ($1,$2,$3,$4)",
      [randomUUID(), row.id, status, reason ? "Rejected: " + reason : "Status updated by Meta webhook"]
    );
    await emitWebhookEvent("template.status_changed", {
      template_id: row.id,
      meta_id: metaId,
      status,
      reason: reason || null,
    });
  }
}
