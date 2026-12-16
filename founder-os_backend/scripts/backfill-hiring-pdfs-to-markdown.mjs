// scripts/backfill-hiring-pdfs-to-markdown.mjs — one-off PDF → markdown drain.
//
// Reads every legacy HumanResourcesPositionDoc row from D1, fetches the PDF
// bytes from the CHAT_FILES KV namespace, extracts text with `unpdf` (script
// dependency only — never bundled into the Worker), converts deterministically
// to markdown (no AI, no invented content), merges multiple PDFs of the same
// (position, kind) in upload order, writes ONE HumanResourcesHiringDoc row per
// (position, kind), then deletes the PDF row + its KV object.
//
// PDFs with missing bytes or empty/scanned extraction are KEPT and reported
// for manual paste — the script never deletes a PDF it could not convert.
//
// Usage (from founder-os_backend):
//   export CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=...
//   node scripts/backfill-hiring-pdfs-to-markdown.mjs           # dry run
//   node scripts/backfill-hiring-pdfs-to-markdown.mjs --apply   # write
import { randomUUID } from 'node:crypto';

const APPLY = process.argv.includes('--apply');
const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID ?? '';
const TOKEN = process.env.CLOUDFLARE_API_TOKEN ?? '';
const DATABASE_ID = '45619af3-feab-48d3-b442-df18f4eadc9b';
const KV_NAMESPACE_ID = '233eb9aa540f48a9a2e21b993252f1aa';

if (!ACCOUNT_ID || !TOKEN) {
  console.error('Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID first:');
  console.error('  export CLOUDFLARE_API_TOKEN=$(grep -E \'^CLOUDFLARE_API_TOKEN=\' ../.env | cut -d= -f2-) CLOUDFLARE_ACCOUNT_ID=$(grep -E \'^CLOUDFLARE_ACCOUNT_ID=\' ../.env | cut -d= -f2-)');
  process.exit(1);
}

const api = async (path, init = {}) => {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(`Cloudflare ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
};

async function d1(sql, params = []) {
  const out = await api(`/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}/query`, {
    method: 'POST',
    body: JSON.stringify({ sql, params }),
  });
  if (!out.success) throw new Error(`D1 failed: ${JSON.stringify(out.errors ?? out).slice(0, 300)}`);
  return out.result?.[0]?.results ?? [];
}

async function kvGet(key) {
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/storage/kv/namespaces/${KV_NAMESPACE_ID}/values/${encodeURIComponent(key)}`,
    { headers: { Authorization: `Bearer ${TOKEN}` } },
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`KV read ${res.status} for ${key}`);
  return Buffer.from(await res.arrayBuffer());
}

async function kvDelete(key) {
  await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/storage/kv/namespaces/${KV_NAMESPACE_ID}/values/${encodeURIComponent(key)}`,
    { method: 'DELETE', headers: { Authorization: `Bearer ${TOKEN}` } },
  ).catch(() => null);
}

/** Deterministic PDF-text → markdown. No AI: headings, bullets and numbered
 *  lists are heuristic; HR refines inline in the editor afterwards. */
export function pdfTextToMarkdown(pages) {
  const lines = String(pages ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    // Page furniture: bare numbers and repeated running heads/footers.
    .filter((l) => !/^\d{1,4}$/.test(l));
  // Drop lines repeated verbatim across the document (headers/footers).
  const counts = new Map();
  for (const l of lines) counts.set(l, (counts.get(l) ?? 0) + 1);
  const body = lines.filter((l) => (counts.get(l) ?? 0) < 3 || l.length > 120);
  const out = [];
  for (let i = 0; i < body.length; i++) {
    const line = body[i];
    const next = body[i + 1] ?? "";
    // Bullet glyphs → markdown list.
    const bullet = line.match(/^[•·◦▪▸○▪‣⁃▪\-*–—]\s+(.*)$/);
    if (bullet) { out.push(`- ${bullet[1].trim()}`); continue; }
    // Numbered / lettered items stay as-is.
    if (/^(\d{1,3}[.)]\s+|[a-z][.)]\s+)/i.test(line) && line.length < 400) {
      out.push(line.replace(/^([a-z][.)])\s+/i, (m) => m.toUpperCase()));
      continue;
    }
    // Standalone short line followed by body text → heading.
    if (line.length <= 80 && !/[.:;]$/.test(line) && next && next.length > 40) {
      out.push(`## ${line}`);
      continue;
    }
    out.push(line);
  }
  // Paragraphs: join wrapped lines, keep lists/headings on their own rows.
  const blocks = [];
  let para = [];
  const flush = () => {
    if (para.length) blocks.push(para.join(" "));
    para = [];
  };
  for (const line of out) {
    if (line.startsWith("## ") || line.startsWith("- ") || /^\d{1,3}[.)]\s/.test(line)) {
      flush();
      blocks.push(line);
    } else {
      para.push(line);
    }
  }
  flush();
  return blocks.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}

const now = () => new Date().toISOString().slice(0, 19).replace("T", " ");

const rows = await d1(
  `SELECT d.id, d.positionId, d.kind, d.title, d.fileName, d.kvKey, d.createdAt, p.name AS positionName
     FROM HumanResourcesPositionDoc d
     LEFT JOIN HumanResourcesHiringPosition p ON p.id = d.positionId
    ORDER BY d.positionId, d.kind, d.createdAt`,
);
if (!rows.length) {
  console.log("No legacy PDF rows — nothing to convert.");
  process.exit(0);
}

const { extractText } = await import('unpdf');
const groups = new Map(); // `${positionId}␟${kind}` → { positionId, kind, positionName, parts: [{title, md}] }
const kept = [];

for (const row of rows) {
  const key = `${row.positionId}␟${row.kind}`;
  const entry = groups.get(key) ?? {
    positionId: String(row.positionId), kind: String(row.kind),
    positionName: String(row.positionName ?? row.positionId), parts: [], legacyIds: [], kvKeys: [],
  };
  groups.set(key, entry);
  entry.legacyIds.push(String(row.id));
  if (row.kvKey) entry.kvKeys.push(String(row.kvKey));
  let bytes = null;
  try {
    bytes = row.kvKey ? await kvGet(String(row.kvKey)) : null;
  } catch (e) {
    kept.push({ ...row, reason: `KV read failed: ${e.message}` });
    entry.errors = (entry.errors ?? 0) + 1;
    continue;
  }
  if (!bytes) {
    entry.parts.push({ title: null, md: "", rowId: String(row.id), kvKey: row.kvKey ? String(row.kvKey) : null, bytes: false });
    continue;
  }
  let text = "";
  try {
    const { text: pages } = await extractText(new Uint8Array(bytes));
    text = (Array.isArray(pages) ? pages.join("\n") : String(pages ?? ""));
  } catch (e) {
    kept.push({ ...row, reason: `PDF parse failed: ${e.message}` });
    entry.errors = (entry.errors ?? 0) + 1;
    continue;
  }
  const md = pdfTextToMarkdown(text);
  entry.parts.push({
    title: String(row.title || row.fileName || ""),
    md,
    rowId: String(row.id),
    kvKey: row.kvKey ? String(row.kvKey) : null,
    empty: md.replace(/\s/g, "").length < 50,
  });
}

console.log(`Legacy PDF rows: ${rows.length} across ${groups.size} (position, kind) groups${APPLY ? "" : " — DRY RUN, nothing written"}.`);

let converted = 0;
for (const entry of groups.values()) {
  const convertible = entry.parts.filter((p) => p.bytes !== false && !p.empty);
  const blocked = entry.parts.filter((p) => p.bytes === false || p.empty);
  const errored = entry.errors ?? 0;
  if (!convertible.length) {
    for (const b of blocked) {
      kept.push({
        id: b.rowId, positionId: entry.positionId, kind: entry.kind,
        title: b.title, reason: b.bytes === false ? "PDF bytes missing from KV" : "no extractable text (scanned?)",
      });
    }
    console.log(`KEEP  ${entry.positionName} / ${entry.kind}: no convertible text (${blocked.length + errored} PDF(s) kept)`);
    continue;
  }
  const merged = convertible
    .map((p) => (convertible.length > 1 && p.title ? `## ${p.title}\n\n${p.md}` : p.md))
    .join("\n\n---\n\n")
    .slice(0, 100 * 1024);
  const existing = await d1(
    `SELECT id, content FROM HumanResourcesHiringDoc WHERE positionId = ? AND kind = ? LIMIT 1`,
    [entry.positionId, entry.kind],
  );
  const existingContent = String(existing[0]?.content ?? "");
  if (existing.length && existingContent.trim()) {
    // HR already wrote this doc — never overwrite it. Keep the PDFs so
    // nothing is lost; HR merges manually and removes them in the UI.
    for (const p of entry.parts) {
      kept.push({
        id: p.rowId, positionId: entry.positionId, kind: entry.kind,
        title: p.title, reason: "HR markdown already exists — merge manually",
      });
    }
    console.log(`KEEP  ${entry.positionName} / ${entry.kind}: HR markdown exists, ${entry.parts.length} PDF(s) kept for manual merge`);
    continue;
  }
  console.log(`${APPLY ? "WRITE " : "WOULD "} ${entry.positionName} / ${entry.kind}: ${convertible.length} PDF(s) → ${merged.length} chars${blocked.length ? ` (${blocked.length} kept: empty/missing)` : ""}`);
  for (const b of blocked) {
    kept.push({
      id: b.rowId, positionId: entry.positionId, kind: entry.kind,
      title: b.title, reason: b.bytes === false ? "PDF bytes missing from KV" : "no extractable text (scanned?)",
    });
  }
  if (!APPLY) {
    console.log("  preview:", JSON.stringify(merged.slice(0, 200)));
    continue;
  }
  if (existing.length) {
    await d1(
      `UPDATE HumanResourcesHiringDoc SET content = ?, updatedBy = 'pdf-backfill', updatedAt = ? WHERE id = ?`,
      [merged, now(), String(existing[0].id)],
    );
  } else {
    await d1(
      `INSERT INTO HumanResourcesHiringDoc (id, positionId, kind, content, updatedBy, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, 'pdf-backfill', ?, ?)`,
      [randomUUID(), entry.positionId, entry.kind, merged, now(), now()],
    );
  }
  // Delete only the PDFs that were actually converted — never the kept ones.
  for (const p of convertible) {
    await d1(`DELETE FROM HumanResourcesPositionDoc WHERE id = ?`, [p.rowId]);
    if (p.kvKey) await kvDelete(p.kvKey);
  }
  converted += 1;
}

console.log(`\nDone: ${converted} markdown doc(s) ${APPLY ? "written" : "would be written"}.`);
if (kept.length) {
  console.log(`Kept ${kept.length} PDF(s) for manual paste:`);
  for (const k of kept) console.log(`  - ${k.positionId} / ${k.kind} · ${k.title || k.id} · ${k.reason}`);
} else {
  console.log("No PDFs kept — legacy table fully drained.");
}
