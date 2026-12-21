// ai-spec-flags.ts — pure helpers for AI-raised required-spec flags.
//
// Intake checks each matched Product Line item against the live required
// checklist. All unanswered required specs for one item + product live on ONE
// spec loop held by Sales (`origin: 'ai'`, `specItems` line by line). The
// existing loop engine owns routing, holds and the management/procurement
// Q&A block; this module creates/consolidates that record idempotently and
// folds Sales' line-by-line answers back into the item spec.
import type { AiSpecItem, LoopRecord } from "./types";

export interface RequiredSpecQuestion {
  key: string;
  question: string;
  productId: string;
}

export interface AiSpecAnswerInput {
  key?: string;
  question?: string;
  answer?: string;
}

const MAX_LOOPS = 100;
const norm = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const linesText = (lines: AiSpecItem[]): string => lines.map((l) => l.question).join("\n");

/** Normalised line list for an AI flag (consolidated `specItems` or legacy
 *  single-question `text` + `specKey`). */
export function aiSpecLines(loop: LoopRecord): AiSpecItem[] {
  const raw = Array.isArray((loop as any)?.specItems) ? (loop as any).specItems : [];
  if (raw.length > 0) {
    return raw
      .map((x: any) => ({
        key: String(x?.key ?? "").trim().slice(0, 120),
        question: String(x?.question ?? "").trim().slice(0, 2000),
        ...(String(x?.answer ?? "").trim() ? { answer: String(x.answer).trim().slice(0, 2000) } : {}),
        ...(x?.answeredAt ? { answeredAt: String(x.answeredAt).slice(0, 40) } : {}),
      }))
      .filter((x: AiSpecItem) => !!x.question);
  }
  if (loop?.origin === "ai" && String(loop?.text ?? "").trim()) {
    return [{ key: String(loop.specKey ?? "").trim().slice(0, 120), question: String(loop.text).trim().slice(0, 2000) }];
  }
  return [];
}

/** Collapse legacy multiple open AI flags for the same product into ONE open
 *  consolidated flag (closed flags stay as history). Idempotent. */
export function consolidateAiSpecFlags(existing: LoopRecord[]): LoopRecord[] {
  const list: LoopRecord[] = Array.isArray(existing) ? existing.map((l) => ({ ...l })) : [];
  const groups = new Map<string, number[]>();
  list.forEach((l, i) => {
    if (l?.kind !== "spec" || l?.origin !== "ai" || l?.status !== "open") return;
    const key = String(l.specProductId ?? "");
    const arr = groups.get(key) ?? [];
    arr.push(i);
    groups.set(key, arr);
  });
  const drop = new Set<number>();
  for (const [productId, idxs] of groups) {
    if (idxs.length === 1) {
      const i = idxs[0];
      const cur = list[i];
      const lines = aiSpecLines(cur);
      if (lines.length > 0 && (!Array.isArray(cur.specItems) || cur.specItems.length === 0)) {
        list[i] = { ...cur, specItems: lines, text: linesText(lines) };
      }
      continue;
    }
    const baseIdx = idxs[0];
    const base = list[baseIdx];
    const lines: AiSpecItem[] = [];
    for (const i of idxs) {
      for (const item of aiSpecLines(list[i])) {
        const dup = lines.find(
          (x) => (item.key && x.key && x.key === item.key) || norm(x.question) === norm(item.question),
        );
        if (dup) {
          if (!dup.answer && item.answer) {
            dup.answer = item.answer;
            dup.answeredAt = item.answeredAt;
          }
          continue;
        }
        lines.push({ ...item });
      }
    }
    const merged: LoopRecord = {
      ...base,
      text: linesText(lines),
      specItems: lines,
      ...(productId ? { specProductId: productId } : {}),
      ...(lines.length === 1 ? { specKey: base.specKey || lines[0].key } : {}),
    };
    if (lines.length !== 1) delete merged.specKey;
    list[baseIdx] = merged;
    for (const i of idxs.slice(1)) drop.add(i);
  }
  return list.filter((_, i) => !drop.has(i));
}

/** Append/create ONE AI spec flag per product with every missing spec as a
 *  line. An existing flag (any status) suppresses duplicate keys/questions
 *  (closed flags never reopen); an open flag absorbs newly discovered lines.
 *  An open human spec flag asking the same question suppresses that AI line. */
export function mergeAiSpecFlags(
  existing: LoopRecord[],
  missing: RequiredSpecQuestion[],
  at: string,
): LoopRecord[] {
  let next = consolidateAiSpecFlags(existing);
  const rows: RequiredSpecQuestion[] = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(missing) ? missing : []) {
    const key = String(raw?.key ?? "").trim().slice(0, 120);
    const question = String(raw?.question ?? "").trim().slice(0, 2000);
    const productId = String(raw?.productId ?? "").trim().slice(0, 120);
    if (!key || !question) continue;
    const k = `${productId}|${key}`;
    if (seen.has(k)) continue;
    seen.add(k);
    rows.push({ key, question, productId });
  }
  if (rows.length === 0) return next.slice(-MAX_LOOPS);

  const groups = new Map<string, RequiredSpecQuestion[]>();
  for (const r of rows) {
    const g = groups.get(r.productId) ?? [];
    g.push(r);
    groups.set(r.productId, g);
  }
  for (const [productId, list] of groups) {
    const humanOpen = next.filter((l) => l?.kind === "spec" && l?.origin !== "ai" && l?.status === "open");
    const wanted = list.filter((r) => !humanOpen.some((h) => norm(h.text) === norm(r.question)));
    if (wanted.length === 0) continue;
    const sameProduct = (l: LoopRecord) =>
      l?.kind === "spec" && l?.origin === "ai"
      && (!productId || !l.specProductId || String(l.specProductId) === productId);
    const existingSame = next.filter(sameProduct);
    const seenKeys = new Set<string>();
    const seenQs = new Set<string>();
    for (const l of existingSame) {
      for (const line of aiSpecLines(l)) {
        if (line.key) seenKeys.add(line.key);
        if (line.question) seenQs.add(norm(line.question));
      }
    }
    const fresh = wanted.filter((r) => !seenKeys.has(r.key) && !seenQs.has(norm(r.question)));
    if (fresh.length === 0) continue;
    const openSame = existingSame.filter((l) => l.status === "open");
    if (openSame.length > 0) {
      const base: LoopRecord = { ...openSame[0] };
      const lines = aiSpecLines(base).map((x) => ({ ...x }));
      for (const r of fresh) {
        if (lines.some((x) => (x.key && x.key === r.key) || norm(x.question) === norm(r.question))) continue;
        lines.push({ key: r.key, question: r.question });
      }
      base.specItems = lines;
      base.text = linesText(lines);
      if (lines.length === 1) base.specKey = base.specKey || lines[0].key;
      else delete base.specKey;
      const drop = new Set(openSame.slice(1).map((l) => String(l.id)));
      next = next.filter((l) => !drop.has(String(l.id))).map((l) => (String(l.id) === String(base.id) ? base : l));
    } else {
      const lines: AiSpecItem[] = fresh.map((r) => ({ key: r.key, question: r.question }));
      next.push({
        id: `lp_ai_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
        kind: "spec",
        text: linesText(lines),
        openedBy: "management",
        openedAt: at,
        holder: "sales",
        status: "open",
        origin: "ai",
        ...(productId ? { specProductId: productId } : {}),
        ...(lines.length === 1 ? { specKey: lines[0].key } : {}),
        specItems: lines,
      });
    }
  }
  return next.slice(-MAX_LOOPS);
}

/** Fold an answered AI line into the specification detail as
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

export interface AiSpecAnswerOutcome {
  loops: LoopRecord[];
  /** Newly applied `Question: answer` pairs to fold into the item spec. */
  pairs: { question: string; answer: string }[];
}

/** Apply line-by-line answers to one consolidated AI spec flag. Partial
 *  answers keep the flag open with only the unanswered lines remaining;
 *  once every line is answered the single flag closes. */
export function applyAiSpecAnswers(
  loops: LoopRecord[],
  loopId: string,
  answers: AiSpecAnswerInput[],
  by: "sales" | "procurement" | "management",
  at: string,
  media?: any[],
): AiSpecAnswerOutcome {
  const list: LoopRecord[] = Array.isArray(loops) ? [...loops] : [];
  const idx = list.findIndex(
    (l) => String(l?.id ?? "") === String(loopId) && l?.kind === "spec" && l?.origin === "ai",
  );
  if (idx < 0) return { loops: list, pairs: [] };
  const cur = list[idx];
  const lines = aiSpecLines(cur).map((x) => ({ ...x }));
  if (lines.length === 0) return { loops: list, pairs: [] };
  const inputs = (Array.isArray(answers) ? answers : [])
    .map((a) => ({
      key: String(a?.key ?? "").trim(),
      question: String(a?.question ?? "").trim(),
      answer: String(a?.answer ?? "").trim(),
    }))
    .filter((a) => a.answer);
  if (inputs.length === 0) return { loops: list, pairs: [] };
  const pairs: { question: string; answer: string }[] = [];
  let touched = false;
  for (const inp of inputs) {
    let line = (inp.key ? lines.find((x) => x.key && x.key === inp.key) : undefined)
      ?? (inp.question ? lines.find((x) => norm(x.question) === norm(inp.question)) : undefined);
    if (!line && lines.length === 1) line = lines[0];
    if (!line) continue;
    line.answer = inp.answer;
    line.answeredAt = at;
    pairs.push({ question: line.question, answer: inp.answer });
    touched = true;
  }
  if (!touched) return { loops: list, pairs: [] };
  const allAnswered = lines.every((x) => String(x.answer ?? "").trim().length > 0);
  const nextRec: LoopRecord = { ...cur, specItems: lines, text: linesText(lines) };
  if (lines.length === 1) nextRec.specKey = nextRec.specKey || lines[0].key;
  else delete nextRec.specKey;
  if (allAnswered) {
    nextRec.status = "answered";
    nextRec.closedAt = at;
    nextRec.answer = {
      text: lines.map((x) => `${x.question}: ${x.answer}`).join("\n").slice(0, 2000),
      by,
      at,
      ...(Array.isArray(media) && media.length ? { media } : {}),
    };
  } else {
    nextRec.status = "open";
    delete nextRec.answer;
    delete nextRec.closedAt;
  }
  list[idx] = nextRec;
  return { loops: list, pairs };
}

/** Completeness mirrors the open AI flags / unanswered lines: answered or
 *  withdrawn flags stop counting, and no AI flags at all leaves manual
 *  completeness untouched. */
export function aiSpecProgress(loops: LoopRecord[]): { kypMissing: string[]; kypComplete: boolean } | null {
  const ai = (Array.isArray(loops) ? loops : []).filter((l) => l?.kind === "spec" && l?.origin === "ai");
  if (ai.length === 0) return null;
  const open = ai.filter((l) => l.status === "open");
  const missing: string[] = [];
  for (const l of open) {
    const lines = aiSpecLines(l);
    if (lines.length === 0) {
      missing.push(l.text);
      continue;
    }
    for (const line of lines) {
      if (!String(line.answer ?? "").trim()) missing.push(line.question);
    }
  }
  return { kypMissing: missing, kypComplete: open.length === 0 };
}
