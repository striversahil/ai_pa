// ai-spec-flags.ts — pure helpers for AI-raised required-spec flags.
//
// Intake checks each matched Product Line item against the live required
// checklist. Every unanswered required spec becomes ONE spec loop held by
// Sales with `origin: 'ai'` + the Product Line attrKey. The existing loop
// engine owns routing, holds and the management/procurement Q&A block; this
// module only creates those records idempotently and folds Sales' answers
// back into the item spec.
import type { LoopRecord } from "./types";

export interface RequiredSpecQuestion {
  key: string;
  question: string;
  productId: string;
}

const MAX_LOOPS = 100;
const norm = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** Append/create AI spec flags for `missing` without duplicating or reopening
 *  an existing flag (same product + attrKey, any status). An open human spec
 *  flag asking the same question also suppresses the AI copy. */
export function mergeAiSpecFlags(
  existing: LoopRecord[],
  missing: RequiredSpecQuestion[],
  at: string,
): LoopRecord[] {
  const next = Array.isArray(existing) ? [...existing] : [];
  for (const row of Array.isArray(missing) ? missing : []) {
    const key = String(row?.key ?? "").trim().slice(0, 120);
    const question = String(row?.question ?? "").trim().slice(0, 2000);
    const productId = String(row?.productId ?? "").trim().slice(0, 120);
    if (!key || !question) continue;
    const already = next.some((l) =>
      l?.kind === "spec"
      && l?.origin === "ai"
      && String(l.specKey ?? "") === key
      && (!productId || !l.specProductId || String(l.specProductId) === productId));
    if (already) continue;
    const humanSame = next.some((l) =>
      l?.kind === "spec" && l?.status === "open" && norm(l.text) === norm(question));
    if (humanSame) continue;
    next.push({
      id: `lp_ai_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      kind: "spec",
      text: question,
      openedBy: "management",
      openedAt: at,
      holder: "sales",
      status: "open",
      origin: "ai",
      specKey: key,
      ...(productId ? { specProductId: productId } : {}),
    });
  }
  return next.slice(-MAX_LOOPS);
}

/** Fold an answered AI flag into the specification detail as
 *  `Question: answer`. An attachment-only answer leaves the text untouched. */
export function appendAiSpecAnswer(spec: unknown, question: unknown, answer: unknown): string {
  const cur = String(spec ?? "");
  const q = String(question ?? "").trim();
  const a = String(answer ?? "").trim();
  if (!q || !a || a === "(attachment)") return cur;
  const line = `${q}: ${a}`.slice(0, 2000);
  if (!cur.trim()) return line;
  if (cur.includes(line)) return cur;
  const lines = cur.split(/\r?\n/);
  const prefix = q.toLowerCase() + ":";
  const idx = lines.findIndex((l) => l.trim().toLowerCase().startsWith(prefix));
  if (idx >= 0) {
    lines[idx] = line;
    return lines.join("\n").slice(0, 2000);
  }
  return `${cur.trimEnd()}\n${line}`.slice(0, 2000);
}

/** Completeness mirrors the open AI flags: answered/withdrawn flags stop
 *  counting, and no AI flags at all means this helper stays out of the way
 *  (manual completeness data is left untouched). */
export function aiSpecProgress(loops: LoopRecord[]): { kypMissing: string[]; kypComplete: boolean } | null {
  const ai = (Array.isArray(loops) ? loops : []).filter((l) => l?.kind === "spec" && l?.origin === "ai");
  if (ai.length === 0) return null;
  const open = ai.filter((l) => l.status === "open");
  return { kypMissing: open.map((l) => l.text), kypComplete: open.length === 0 };
}
