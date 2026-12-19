import { randomUUID } from "node:crypto";
import { execute, one, q } from "./db";
import { normalizeIdentity } from "./lead-utils";
import type { Channel, ContactIdentityRecord, ContactRecord } from "./types";

export interface ContactInput {
  channel: Channel;
  identifier: string;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  company?: string | null;
}

export async function getContact(id: string): Promise<ContactRecord | null> {
  return one<ContactRecord>("SELECT * FROM contacts WHERE id = $1", [id]);
}

export async function findContactByIdentity(
  channel: Channel,
  identifier: string
): Promise<ContactRecord | null> {
  const normalized = normalizeIdentity(channel, identifier);
  return one<ContactRecord>(
    `SELECT ct.* FROM contact_identities ci
       JOIN contacts ct ON ct.id = ci.contact_id
      WHERE ci.channel = $1 AND ci.identifier = $2`,
    [channel, normalized]
  );
}

export async function listContactIdentities(contactId: string): Promise<ContactIdentityRecord[]> {
  const result = await q<ContactIdentityRecord>(
    "SELECT * FROM contact_identities WHERE contact_id = $1 ORDER BY created_at ASC",
    [contactId]
  );
  return result.rows;
}

async function touchContact(contactId: string, patch: Partial<ContactRecord>): Promise<void> {
  const entries = Object.entries(patch).filter(([, value]) => value !== undefined);
  if (entries.length === 0) return;
  const sets = entries.map(([key], index) => `${key} = $${index + 2}`);
  await execute(
    `UPDATE contacts SET ${sets.join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
    [contactId, ...entries.map(([, value]) => value ?? null)]
  );
}

/** Links an extra identity to a contact without stealing it from another contact. */
export async function linkIdentity(
  contactId: string,
  channel: Channel,
  identifier: string,
  displayName?: string | null
): Promise<ContactIdentityRecord | null> {
  const normalized = normalizeIdentity(channel, identifier);
  if (!normalized) return null;
  const existing = await one<ContactIdentityRecord>(
    "SELECT * FROM contact_identities WHERE channel = $1 AND identifier = $2",
    [channel, normalized]
  );
  if (existing) {
    if (existing.contact_id !== contactId) return existing;
    if (displayName && displayName.trim() && !existing.display_name) {
      await execute("UPDATE contact_identities SET display_name = $2 WHERE id = $1", [
        existing.id,
        displayName.trim().slice(0, 120),
      ]);
    }
    return existing;
  }
  const id = randomUUID();
  await execute(
    `INSERT OR IGNORE INTO contact_identities (id, contact_id, channel, identifier, display_name)
     VALUES ($1,$2,$3,$4,$5)`,
    [id, contactId, channel, normalized, displayName?.trim().slice(0, 120) || null]
  );
  return one<ContactIdentityRecord>(
    "SELECT * FROM contact_identities WHERE channel = $1 AND identifier = $2",
    [channel, normalized]
  );
}

export async function findOrCreateContact(
  input: ContactInput
): Promise<{ contact: ContactRecord; created: boolean }> {
  const normalized = normalizeIdentity(input.channel, input.identifier);
  const existingIdentity = await one<ContactIdentityRecord>(
    "SELECT * FROM contact_identities WHERE channel = $1 AND identifier = $2",
    [input.channel, normalized]
  );
  if (existingIdentity) {
    const contact = (await getContact(existingIdentity.contact_id)) as ContactRecord;
    const patch: Partial<ContactRecord> = {};
    const cleanName = input.name?.trim();
    if (cleanName && (!contact.name || contact.name === contact.phone || contact.name === input.identifier)) {
      patch.name = cleanName.slice(0, 120);
    }
    if (input.phone?.trim() && !contact.phone) patch.phone = input.phone.trim();
    if (input.email?.trim() && !contact.email) patch.email = input.email.trim().toLowerCase();
    if (input.company?.trim() && !contact.company) patch.company = input.company.trim().slice(0, 160);
    if (Object.keys(patch).length > 0) await touchContact(contact.id, patch);
    if (input.name?.trim() && existingIdentity.display_name !== input.name.trim().slice(0, 120)) {
      await execute("UPDATE contact_identities SET display_name = CASE WHEN display_name IS NULL OR display_name = '' THEN $2 ELSE display_name END WHERE id = $1", [
        existingIdentity.id,
        input.name.trim().slice(0, 120),
      ]);
    }
    return { contact: (await getContact(contact.id)) as ContactRecord, created: false };
  }

  const id = randomUUID();
  const name =
    input.name?.trim().slice(0, 120) ||
    input.company?.trim().slice(0, 120) ||
    input.phone?.trim() ||
    (input.channel === "EMAIL" ? normalized : "") ||
    normalized;
  await execute(
    `INSERT INTO contacts (id, name, phone, email, company, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`,
    [
      id,
      name,
      input.phone?.trim() || null,
      input.email?.trim().toLowerCase() || null,
      input.company?.trim().slice(0, 160) || null,
    ]
  );
  const identity = await linkIdentity(id, input.channel, normalized, input.name?.trim() || null);
  if (!identity || identity.contact_id !== id) {
    // Another request linked the same identity concurrently; keep the winner.
    await execute("DELETE FROM contacts WHERE id = $1", [id]);
    const winner = identity ? await getContact(identity.contact_id) : null;
    if (winner) return { contact: winner, created: false };
    throw new Error("Could not create contact identity.");
  }
  return { contact: (await getContact(id)) as ContactRecord, created: true };
}

/** Contact identity for WhatsApp numbers; profile names fill blank name fields. */
export async function ensureWhatsAppContact(
  phone: string,
  profileName?: string | null
): Promise<ContactRecord> {
  const { contact } = await findOrCreateContact({
    channel: "WHATSAPP",
    identifier: phone,
    name: profileName?.trim() || null,
    phone,
  });
  return contact;
}

export async function renameContact(contactId: string, name: string): Promise<void> {
  const clean = name.trim().slice(0, 120);
  if (!clean) return;
  await touchContact(contactId, { name: clean });
  await execute("UPDATE contact_identities SET display_name = $2 WHERE contact_id = $1", [contactId, clean]);
}

export async function listContacts(options: {
  search?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<{ contacts: ContactRecord[]; total: number }> {
  const params: unknown[] = [];
  const term = options.search?.trim().toLowerCase();
  let where = "";
  if (term) {
    params.push("%" + term + "%");
    const n = params.length;
    where = ` WHERE (LOWER(name) LIKE $${n} OR LOWER(COALESCE(phone,'')) LIKE $${n}
      OR LOWER(COALESCE(email,'')) LIKE $${n} OR LOWER(COALESCE(company,'')) LIKE $${n})`;
  }
  const total = await one<{ count: number }>("SELECT COUNT(*) AS count FROM contacts" + where, params);
  const limit = Math.max(1, Math.min(200, options.limit || 100));
  params.push(limit);
  const limitIndex = params.length;
  params.push(Math.max(0, Math.round(options.offset || 0)));
  const rows = await q<ContactRecord>(
    "SELECT * FROM contacts" + where + " ORDER BY updated_at DESC LIMIT $" + limitIndex + " OFFSET $" + params.length,
    params
  );
  return { contacts: rows.rows, total: Number(total?.count || 0) };
}

export async function updateContactFields(
  contactId: string,
  patch: Partial<Pick<ContactRecord, "name" | "company" | "email" | "phone" | "notes">>
): Promise<ContactRecord | null> {
  const clean: Partial<ContactRecord> = {};
  if (patch.name !== undefined) clean.name = String(patch.name).trim().slice(0, 120);
  if (patch.company !== undefined) clean.company = String(patch.company).trim().slice(0, 160) || null;
  if (patch.email !== undefined) clean.email = String(patch.email).trim().toLowerCase() || null;
  if (patch.phone !== undefined) clean.phone = String(patch.phone).trim() || null;
  if (patch.notes !== undefined) clean.notes = String(patch.notes).trim() || null;
  await touchContact(contactId, clean);
  return getContact(contactId);
}
