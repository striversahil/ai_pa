import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { execute, one, q } from "./db";
import { API_SCOPES, type ApiScope } from "./api-scopes";

export { API_SCOPES };
export type { ApiScope };

export interface ApiKeyRecord {
  id: string;
  name: string;
  key_prefix: string;
  scopes: ApiScope[];
  enabled: boolean;
  last_used_at: string | null;
  created_at: string;
  revoked_at: string | null;
}

function hashKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function cleanScopes(input: unknown): ApiScope[] {
  const raw = Array.isArray(input)
    ? input
    : typeof input === "string"
      ? input.split(/[\s,]+/)
      : [];
  const scopes = raw
    .map((item) => String(item).trim())
    .filter((item): item is ApiScope => (API_SCOPES as readonly string[]).includes(item));
  return scopes.length > 0 ? [...new Set(scopes)] : ["read"];
}

export function hasScope(key: Pick<ApiKeyRecord, "scopes">, scope: ApiScope): boolean {
  const scopes = key.scopes || [];
  return scopes.includes("admin") || scopes.includes("*" as ApiScope) || scopes.includes(scope);
}

function toPublic(row: Record<string, unknown>): ApiKeyRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    key_prefix: String(row.key_prefix),
    scopes: cleanScopes(row.scopes),
    enabled: Boolean(row.enabled),
    last_used_at: (row.last_used_at as string | null) || null,
    created_at: String(row.created_at),
    revoked_at: (row.revoked_at as string | null) || null,
  };
}

export async function listApiKeys(): Promise<ApiKeyRecord[]> {
  const result = await q("SELECT * FROM api_keys ORDER BY created_at DESC");
  return result.rows.map(toPublic);
}

export async function createApiKey(input: {
  name?: unknown;
  scopes?: unknown;
}): Promise<{ apiKey: ApiKeyRecord; secret: string }> {
  const name = String(input.name || "").trim().slice(0, 120);
  if (!name) throw new Error("Give the API key a name.");
  const scopes = cleanScopes(input.scopes);
  const secret = "apf_live_" + randomBytes(32).toString("base64url");
  const id = randomBytes(12).toString("hex");
  const prefix = secret.slice(0, 16);
  await execute(
    `INSERT INTO api_keys (id, name, key_prefix, key_hash, scopes, enabled)
     VALUES ($1,$2,$3,$4,$5,1)`,
    [id, name, prefix, hashKey(secret), JSON.stringify(scopes)]
  );
  const row = await one("SELECT * FROM api_keys WHERE id = $1", [id]);
  return { apiKey: toPublic(row || {}), secret };
}

export async function revokeApiKey(id: string): Promise<ApiKeyRecord | null> {
  await execute(
    "UPDATE api_keys SET enabled = 0, revoked_at = CURRENT_TIMESTAMP WHERE id = $1",
    [id]
  );
  const row = await one("SELECT * FROM api_keys WHERE id = $1", [id]);
  return row ? toPublic(row) : null;
}

function bearerToken(request: Request): string {
  const header = request.headers.get("authorization") || "";
  if (header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  return (request.headers.get("x-api-key") || "").trim();
}

export async function authenticateApiKey(request: Request): Promise<ApiKeyRecord | null> {
  const token = bearerToken(request);
  if (!token || !token.startsWith("apf_live_")) return null;
  const hash = hashKey(token);
  const row = await one("SELECT * FROM api_keys WHERE key_hash = $1 AND enabled = 1", [hash]);
  if (!row) return null;
  const stored = String(row.key_hash || "");
  const left = Buffer.from(hash);
  const right = Buffer.from(stored);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  await execute("UPDATE api_keys SET last_used_at = CURRENT_TIMESTAMP WHERE id = $1", [String(row.id)]);
  return toPublic(row);
}
