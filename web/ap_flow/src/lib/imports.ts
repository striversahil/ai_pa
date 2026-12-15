import { randomUUID } from "node:crypto";
import { getD1, q, one } from "./db";
import { parseSpreadsheet, autoMap, type AutoMapping } from "./excel";
import { extractVariables } from "./template-payload";
import { normalizePhone } from "./phone";
import { getSendingSettings } from "./settings";
import type {
  ColumnMapping,
  ImportRecord,
  ImportRowPreview,
  ImportSummary,
  TemplateRecord,
} from "./types";

function isOptedIn(value: string | undefined): boolean {
  if (!value) return true;
  return !/^(no|false|0|stop|unsubscribed|opted.?out)$/i.test(value.trim());
}

export async function createImportFromFile(
  buffer: Buffer,
  filename: string,
  templateId: string
): Promise<ImportSummary> {
  const template = await one<TemplateRecord>("SELECT * FROM templates WHERE id = $1", [templateId]);
  if (!template) throw new Error("Choose a template before uploading a file.");
  const parsed = await parseSpreadsheet(buffer, filename);
  const variables = extractVariables(template.body_text);
  const hasMedia = ["IMAGE", "VIDEO", "DOCUMENT"].includes(template.header_type);
  const auto = autoMap(parsed.headers, variables, hasMedia);
  const importId = randomUUID();
  await q(
    "INSERT INTO imports (id, filename, headers, mapping, total_rows, template_id, created_at) VALUES ($1,$2,$3,$4,$5,$6,CURRENT_TIMESTAMP)",
    [importId, filename, JSON.stringify(parsed.headers), JSON.stringify(auto), parsed.totalRows, templateId]
  );

  const rows = parsed.rows;
  const db = getD1();
  let batch = [];
  for (let index = 0; index < rows.length; index += 1) {
    batch.push(
      db
        .prepare(
          "INSERT INTO import_rows (id, import_id, row_number, raw, status, created_at) VALUES (?,?,?,?, 'PENDING', CURRENT_TIMESTAMP)"
        )
        .bind(randomUUID(), importId, index + 2, JSON.stringify(rows[index]))
    );
    if (batch.length >= 50) {
      await db.batch(batch);
      batch = [];
    }
  }
  if (batch.length > 0) await db.batch(batch);

  return validateImport(importId, auto as ColumnMapping);
}

export async function validateImport(
  importId: string,
  mapping: ColumnMapping
): Promise<ImportSummary> {
  const importRow = await one<ImportRecord>("SELECT * FROM imports WHERE id = $1", [importId]);
  if (!importRow) throw new Error("Import not found.");
  const template = await one<TemplateRecord>("SELECT * FROM templates WHERE id = $1", [
    importRow.template_id,
  ]);
  if (!template) throw new Error("The template for this import is missing.");
  if (!mapping.phone || !importRow.headers.includes(mapping.phone)) {
    throw new Error("Map the phone column before validating.");
  }
  const variables = extractVariables(template.body_text);
  for (const variable of variables) {
    const header = mapping.vars?.[variable];
    if (!header || !importRow.headers.includes(header)) {
      throw new Error("Map a column for variable {{" + variable + "}}.");
    }
  }
  const settings = await getSendingSettings();
  const suppressionRows = await q<{ phone: string }>("SELECT phone FROM suppressions");
  const suppressed = new Set(suppressionRows.rows.map((row) => row.phone));
  const rowsResult = await q<{ id: string; row_number: number; raw: Record<string, string> }>(
    "SELECT id, row_number, raw FROM import_rows WHERE import_id = $1 ORDER BY row_number",
    [importId]
  );

  const hasMedia = ["IMAGE", "VIDEO", "DOCUMENT"].includes(template.header_type);
  const updates: Array<{
    id: string;
    phone: string | null;
    params: Record<string, string>;
    media: string | null;
    optedIn: boolean;
    status: string;
    error: string | null;
  }> = [];
  const errors: Array<{ row_number: number; error: string }> = [];
  let valid = 0;
  let invalid = 0;
  let suppressedCount = 0;

  for (const row of rowsResult.rows) {
    const raw = row.raw || {};
    const phone = normalizePhone(raw[mapping.phone], settings.defaultCountry);
    const params: Record<string, string> = {};
    const missing: string[] = [];
    for (const variable of variables) {
      const value = (raw[mapping.vars[variable]] || "").trim();
      if (!value) missing.push(variable);
      params[variable] = value;
    }
    let media: string | null = mapping.media ? (raw[mapping.media] || "").trim() || null : null;
    if (!media && hasMedia) media = template.header_media_url || null;
    const optedIn = mapping.optIn ? isOptedIn(raw[mapping.optIn]) : true;

    let status = "VALID";
    let error: string | null = null;
    if (!phone) {
      status = "INVALID";
      error = "Invalid phone number";
    } else if (missing.length > 0) {
      status = "INVALID";
      error = "Missing variable value for {{" + missing.join("}}, {{") + "}}";
    } else if (!optedIn) {
      status = "INVALID";
      error = "No opt-in consent on file";
    } else if (hasMedia && (!media || !/^https:\/\//i.test(media))) {
      status = "INVALID";
      error = "Missing or invalid HTTPS media URL";
    } else if (suppressed.has(phone)) {
      status = "SUPPRESSED";
      error = "Number is on the opt-out list";
    }

    if (status === "VALID") valid += 1;
    else if (status === "SUPPRESSED") suppressedCount += 1;
    else {
      invalid += 1;
      errors.push({ row_number: row.row_number, error: error || "Invalid row" });
    }
    updates.push({ id: row.id, phone, params, media, optedIn, status, error });
  }

  const db = getD1();
  let batch = [];
  for (const row of updates) {
    batch.push(
      db
        .prepare(
          "UPDATE import_rows SET phone = ?, params = ?, media_url = ?, opted_in = ?, status = ?, error = ? WHERE id = ?"
        )
        .bind(
          row.phone,
          JSON.stringify(row.params),
          row.media,
          row.optedIn ? 1 : 0,
          row.status,
          row.error,
          row.id
        )
    );
    if (batch.length >= 50) {
      await db.batch(batch);
      batch = [];
    }
  }
  if (batch.length > 0) await db.batch(batch);

  await q(
    "UPDATE imports SET mapping = $2, total_rows = $3, valid_rows = $4, invalid_rows = $5, suppressed_rows = $6, errors = $7 WHERE id = $1",
    [
      importId,
      JSON.stringify(mapping),
      updates.length,
      valid,
      invalid,
      suppressedCount,
      JSON.stringify(errors.slice(0, 100)),
    ]
  );
  return getImportSummary(importId);
}

export async function getImportSummary(importId: string): Promise<ImportSummary> {
  const importRow = await one<ImportRecord>("SELECT * FROM imports WHERE id = $1", [importId]);
  if (!importRow) throw new Error("Import not found.");
  const previewResult = await q<ImportRowPreview>(
    "SELECT row_number, phone, params, media_url, status, error FROM import_rows WHERE import_id = $1 ORDER BY row_number LIMIT 12",
    [importId]
  );
  const errors = importRow.errors || [];
  return {
    import: importRow,
    preview: previewResult.rows,
    errors: errors.slice(0, 30),
  };
}

export async function getImportRows(importId: string): Promise<Array<{
  id: string;
  row_number: number;
  phone: string;
  params: Record<string, string>;
  media_url: string | null;
}>> {
  const result = await q<{
    id: string;
    row_number: number;
    phone: string;
    params: Record<string, string>;
    media_url: string | null;
  }>(
    "SELECT id, row_number, phone, params, media_url FROM import_rows WHERE import_id = $1 AND status = 'VALID' ORDER BY row_number",
    [importId]
  );
  return result.rows;
}
