// Frontend mirror of founder-os_backend/src/automations/human-resources/
// hiring-positions-parse.ts — keep slot rules, video URL validation, name
// identity and filter semantics identical on both sides.
import type { HiringDocKind, HrHiringDoc, HrHiringPosition, HrPositionDoc } from "./types";

/** Non-empty markdown document for a kind, or null. */
export function markdownFor(position: HrHiringPosition, kind: HiringDocKind): HrHiringDoc | null {
  const doc = position.docs?.[kind] ?? null;
  return doc && String(doc.content ?? "").trim() ? doc : null;
}

/** Legacy PDF uploads for a kind (read-only; drained by the backfill). */
export function legacyPdfsFor(position: HrHiringPosition, kind: HiringDocKind): HrPositionDoc[] {
  const list = position.legacyPdfs?.[kind];
  if (Array.isArray(list)) return list;
  // Pre-migration payloads carried PDF arrays under `docs`.
  const old = (position as unknown as { docs?: unknown }).docs as Record<string, unknown> | null;
  const oldList = old && Array.isArray((old as Record<string, unknown>)[kind])
    ? ((old as Record<string, HrPositionDoc[]>)[kind] as HrPositionDoc[])
    : [];
  return oldList;
}

/** A kind counts when it has markdown or at least one legacy PDF. */
export function hasDoc(position: HrHiringPosition, kind: HiringDocKind): boolean {
  return !!markdownFor(position, kind) || legacyPdfsFor(position, kind).length > 0;
}

export type HiringFilter =
  | "all"
  | "missing-jd"
  | "missing-sop"
  | "missing-questionnaire"
  | "missing-video"
  | "complete";

export const HIRING_FILTERS: { key: HiringFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "missing-jd", label: "Missing JD" },
  { key: "missing-sop", label: "Missing SOP" },
  { key: "missing-questionnaire", label: "Missing questionnaire" },
  { key: "missing-video", label: "Missing walkthrough" },
  { key: "complete", label: "Complete" },
];

export function docsFor(position: HrHiringPosition, kind: HiringDocKind): HrPositionDoc[] {
  const list = position.docs?.[kind];
  return Array.isArray(list) ? list : [];
}

/** Kinds with no markdown document and no legacy PDF (a role holds exactly one of each). */
export function missingDocs(position: HrHiringPosition): HiringDocKind[] {
  const out: HiringDocKind[] = [];
  if (!hasDoc(position, "jd")) out.push("jd");
  if (!hasDoc(position, "sop")) out.push("sop");
  if (!hasDoc(position, "questionnaire")) out.push("questionnaire");
  return out;
}

/** A position is complete only with all three documents and a walkthrough link. */
export function isComplete(position: HrHiringPosition): boolean {
  return missingDocs(position).length === 0 && !!position.videoUrl;
}

function matchesQuery(position: HrHiringPosition, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (position.name.toLowerCase().includes(q)) return true;
  if (String(position.videoUrl ?? "").toLowerCase().includes(q)) return true;
  const haystacks: string[] = [];
  for (const kind of ["jd", "sop", "questionnaire"] as const) {
    const md = markdownFor(position, kind);
    if (md) haystacks.push(String(md.content ?? "").slice(0, 8192));
    for (const doc of legacyPdfsFor(position, kind)) {
      haystacks.push(String(doc.title ?? ""), String(doc.fileName ?? ""));
    }
  }
  return haystacks.some((value) => String(value ?? "").toLowerCase().includes(q));
}

export function filterHiringPositions(
  positions: HrHiringPosition[],
  query: string,
  filter: HiringFilter,
): HrHiringPosition[] {
  return (positions ?? []).filter((position) => {
    if (filter === "missing-jd" && hasDoc(position, "jd")) return false;
    if (filter === "missing-sop" && hasDoc(position, "sop")) return false;
    if (filter === "missing-questionnaire" && hasDoc(position, "questionnaire")) return false;
    if (filter === "missing-video" && position.videoUrl) return false;
    if (filter === "complete" && !isComplete(position)) return false;
    return matchesQuery(position, query);
  });
}

/** Same identity rule as the backend (punctuation/case/space-insensitive). */
export function positionNameKey(value: string): string {
  return String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Position picker suggestions: employee designations + existing positions. */
export function hiringPositionSuggestions(
  designations: (string | null | undefined)[],
  positions: HrHiringPosition[],
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [...(designations ?? []), ...(positions ?? []).map((p) => p.name)]) {
    const name = String(raw ?? "").replace(/\s+/g, " ").trim();
    if (!name) continue;
    const key = positionNameKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

export function hiringStats(positions: HrHiringPosition[]) {
  let complete = 0;
  let missingDocPositions = 0;
  let missingVideo = 0;
  for (const position of positions ?? []) {
    if (isComplete(position)) complete += 1;
    if (missingDocs(position).length > 0) missingDocPositions += 1;
    if (!position.videoUrl) missingVideo += 1;
  }
  return {
    total: (positions ?? []).length,
    complete,
    missingDocs: missingDocPositions,
    missingVideo,
  };
}

/** mirror: backend hiring-positions-parse.ts#cleanVideoUrl */
export const MAX_VIDEO_URL_LENGTH = 2000;

export function cleanVideoUrl(value: string): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (raw.length > MAX_VIDEO_URL_LENGTH) {
    throw new Error("Video link is too long (max " + MAX_VIDEO_URL_LENGTH + " characters)");
  }
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : "https://" + raw;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("Enter a valid video walkthrough link");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Video link must start with http:// or https://");
  }
  return parsed.toString();
}
