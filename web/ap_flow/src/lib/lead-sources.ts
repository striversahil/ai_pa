import { execute, one, q } from "./db";
import { builtinSourceId } from "./lead-utils";
import type { Channel, LeadSourceRecord, UserRecord } from "./types";

export const BUILTIN_SOURCES: Array<{ id: string; channel: Channel; name: string }> = [
  { id: "builtin:whatsapp", channel: "WHATSAPP", name: "WhatsApp" },
  { id: "builtin:email", channel: "EMAIL", name: "Email" },
  { id: "builtin:indiamart", channel: "INDIAMART", name: "IndiaMART" },
  { id: "builtin:tradeindia", channel: "TRADEINDIA", name: "TradeIndia" },
  { id: "builtin:alibaba", channel: "ALIBABA", name: "Alibaba.com" },
  { id: "builtin:justdial", channel: "JUSTDIAL", name: "JustDial" },
  { id: "builtin:meta_ads", channel: "META_ADS", name: "Meta Ads" },
  { id: "builtin:web", channel: "WEB", name: "Web forms" },
  { id: "builtin:manual", channel: "MANUAL", name: "Manual entry" },
  { id: "builtin:other", channel: "OTHER", name: "Other" },
];

const globalSources = globalThis as unknown as { __apBuiltinSources?: Promise<void> };

export async function ensureBuiltinSources(): Promise<void> {
  if (!globalSources.__apBuiltinSources) {
    globalSources.__apBuiltinSources = (async () => {
      const placeholders = BUILTIN_SOURCES.map(
        (_, index) => `($${index * 3 + 1},$${index * 3 + 2},'builtin',$${index * 3 + 3},1,'{}')`
      ).join(",");
      const params = BUILTIN_SOURCES.flatMap((source) => [source.id, source.channel, source.name]);
      await execute(`INSERT OR IGNORE INTO lead_sources (id, channel, provider, name, enabled, config) VALUES ${placeholders}`, params);
    })().catch((error) => {
      globalSources.__apBuiltinSources = undefined;
      throw error;
    });
  }
  return globalSources.__apBuiltinSources;
}

export async function listLeadSources(): Promise<LeadSourceRecord[]> {
  await ensureBuiltinSources();
  const result = await q<LeadSourceRecord>(
    "SELECT * FROM lead_sources ORDER BY enabled DESC, channel ASC, name ASC"
  );
  return result.rows;
}

export async function getLeadSource(id: string): Promise<LeadSourceRecord | null> {
  return one<LeadSourceRecord>("SELECT * FROM lead_sources WHERE id = $1", [id]);
}

export async function resolveLeadSource(channel: Channel, sourceId?: string | null): Promise<LeadSourceRecord> {
  if (sourceId) {
    const source = await getLeadSource(sourceId);
    if (!source) throw new Error("Lead source not found.");
    return source;
  }
  const builtinId = builtinSourceId(channel);
  const existing = await getLeadSource(builtinId);
  if (existing) return existing;
  const name = BUILTIN_SOURCES.find((item) => item.id === builtinId)?.name || channel;
  await execute(
    `INSERT OR IGNORE INTO lead_sources (id, channel, provider, name, enabled, config)
     VALUES ($1,$2,'builtin',$3,1,'{}')`,
    [builtinId, channel, name]
  );
  return (await getLeadSource(builtinId)) as LeadSourceRecord;
}

export async function listUsers(): Promise<Array<Pick<UserRecord, "id" | "name" | "email">>> {
  const result = await q<Pick<UserRecord, "id" | "name" | "email">>(
    "SELECT id, name, email FROM users ORDER BY name ASC"
  );
  return result.rows;
}
