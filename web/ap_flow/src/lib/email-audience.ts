import { randomUUID } from "node:crypto";
import { execute, one, q } from "./db";
import { findOrCreateContact } from "./contacts";
import { isValidEmail, normalizeEmail } from "./email-utils";
import type {
  EmailAudienceContact,
  EmailAudienceStats,
  EmailSuppressionRecord,
} from "./email-types";

interface AudienceRow {
  contact_id: string;
  name: string;
  email: string;
  company: string | null;
  lead_id: string | null;
}

export async function listEmailSuppressions(): Promise<EmailSuppressionRecord[]> {
  const result = await q<EmailSuppressionRecord>(
    "SELECT * FROM email_suppressions ORDER BY created_at DESC LIMIT 500"
  );
  return result.rows.map((row) => ({ ...row, metadata: row.metadata || {} }));
}

export async function getEmailSuppression(email: string): Promise<EmailSuppressionRecord | null> {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  return one<EmailSuppressionRecord>("SELECT * FROM email_suppressions WHERE email = $1", [normalized]);
}

export async function addEmailSuppression(
  email: string,
  reason = "manual",
  source = "manual",
  metadata: Record<string, unknown> = {}
): Promise<EmailSuppressionRecord> {
  const normalized = normalizeEmail(email);
  if (!isValidEmail(normalized)) throw new Error("Enter a valid email address.");
  await execute(
    `INSERT INTO email_suppressions (id, email, reason, source, metadata)
     VALUES ($1,$2,$3,$4,$5) ON CONFLICT (email) DO NOTHING`,
    [randomUUID(), normalized, String(reason || "manual").trim().slice(0, 120) || "manual", source.slice(0, 60), metadata]
  );
  const row = await one<EmailSuppressionRecord>("SELECT * FROM email_suppressions WHERE email = $1", [normalized]);
  if (!row) throw new Error("Could not add email suppression.");
  return { ...row, metadata: row.metadata || {} };
}

export async function removeEmailSuppression(email: string): Promise<boolean> {
  const normalized = normalizeEmail(email);
  if (!isValidEmail(normalized)) return false;
  return (await execute("DELETE FROM email_suppressions WHERE email = $1", [normalized])) > 0;
}

export async function listEmailAudience(): Promise<{
  contacts: EmailAudienceContact[];
  stats: EmailAudienceStats;
}> {
  const rows = await q<AudienceRow>(
    `SELECT c.id AS contact_id, c.name, lower(trim(c.email)) AS email, c.company,
            (SELECT id FROM leads l WHERE l.contact_id = c.id ORDER BY l.created_at ASC LIMIT 1) AS lead_id
       FROM contacts c
      WHERE c.email IS NOT NULL AND trim(c.email) <> ''
     UNION
     SELECT c.id AS contact_id, c.name, lower(trim(ci.identifier)) AS email, c.company,
            (SELECT id FROM leads l WHERE l.contact_id = c.id ORDER BY l.created_at ASC LIMIT 1) AS lead_id
       FROM contact_identities ci
       JOIN contacts c ON c.id = ci.contact_id
      WHERE ci.channel = 'EMAIL' AND trim(ci.identifier) <> ''
     ORDER BY email ASC`
  );
  const suppressions = await q<{ email: string; reason: string }>(
    "SELECT email, reason FROM email_suppressions"
  );
  const blocked = new Map(suppressions.rows.map((row) => [normalizeEmail(row.email), row.reason]));
  const seen = new Set<string>();
  const contacts: EmailAudienceContact[] = [];
  for (const row of rows.rows) {
    const email = normalizeEmail(row.email);
    if (!isValidEmail(email) || seen.has(email)) continue;
    seen.add(email);
    const reason = blocked.get(email) || null;
    contacts.push({
      contact_id: row.contact_id,
      name: row.name || email,
      email,
      company: row.company || null,
      lead_id: row.lead_id || null,
      suppressed: Boolean(reason),
      suppression_reason: reason,
    });
  }
  const suppressed = contacts.filter((contact) => contact.suppressed).length;
  return {
    contacts,
    stats: { total: contacts.length, eligible: contacts.length - suppressed, suppressed },
  };
}

export async function addEmailAudienceContact(input: {
  name?: string;
  email: string;
  company?: string;
}): Promise<EmailAudienceContact> {
  const email = normalizeEmail(input.email);
  if (!isValidEmail(email)) throw new Error("Enter a valid email address.");
  const name = String(input.name || "").trim().slice(0, 120);
  const company = String(input.company || "").trim().slice(0, 160) || null;
  const { contact } = await findOrCreateContact({
    channel: "EMAIL",
    identifier: email,
    name: name || email,
    email,
    company,
  });
  const lead = await one<{ id: string }>(
    "SELECT id FROM leads WHERE contact_id = $1 ORDER BY created_at ASC LIMIT 1",
    [contact.id]
  );
  const suppression = await getEmailSuppression(email);
  const contacts = await listEmailAudience();
  const current = contacts.contacts.find((row) => row.contact_id === contact.id && row.email === email);
  return (
    current || {
      contact_id: contact.id,
      name: contact.name || name || email,
      email,
      company: contact.company || company,
      lead_id: lead?.id || null,
      suppressed: Boolean(suppression),
      suppression_reason: suppression?.reason || null,
    }
  );
}
