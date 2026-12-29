// core-quote/copy.ts — Quote follow-up analyzer copy actions (pure).
// Recovered from the retired Zoho Sent Analyzer: an editable priority-call-list
// prompt plus Copy Filtered Quotes, Copy Analytics and Copy Prompt + Quotes.
// Every builder takes the full filtered rows (all pages, current sort/order).
import type { AnalysisField, CoreQuote } from "./types";

export const QUOTE_PROMPT_STORAGE_KEY = "quote_analysis_prompt_template";

export const DEFAULT_QUOTE_PROMPT = `## Role
You are a senior sales operations analyst reviewing active sent quotations to build a same-day, priority-ranked call list for the sales team.
## Context
Today's date: {{TODAY_DATE}} {{TODAY_DAY}}
Active sent quotations in scope: {{TOTAL_ESTIMATES}}
Total quoted value in scope: {{TOTAL_VALUE}}
Use today's date to judge "overdue", "delay", and "recent" — do not assume.
## Task
Analyze every quotation provided below and produce a single, fully-sorted priority call list — highest priority to call first.
## Step 1 — Analyze each quotation (internal reasoning, do this before sorting)
For every quotation, evaluate:
- Latest internal follow-up note + what it signals
- Follow-up history and any gaps/delays (using today's date)
- Customer responses / questions asked
- Deal stage and urgency
- Purchase intent (explicit vs implied)
- Risk of losing the order
- Expected order value (if stated — never estimate or invent one)
If the notes don't give enough signal to judge urgency, mark that quotation as:
"Insufficient information to determine urgency" — and still include it in the final list at 🟢 Low priority (do not drop it).
## Step 2 — Assign priority tier
🔴 Critical — customer is actively waiting on us, hot buying signal, or imminent risk of losing the order
🟠 High — strong intent or overdue follow-up, not yet at risk of loss
🟡 Medium — engaged but no urgency signal / early-stage discussion
🟢 Low — asked to be contacted later, closed/converted, no current intent, or insufficient info
Tie-break logic when signals conflict:
1. "Customer waiting on us" always outranks "high value" alone.
2. Risk-of-loss outranks stage/value.
3. Higher value only breaks ties between quotations in the same tier.
## Step 3 — Sort
Order all quotations highest → lowest priority. Within the same tier, most urgent/time-sensitive first.
## Step 4 — Self-check before responding
Count the quotations you were given vs. the quotations in your output. They must match exactly. If any are missing, add them before finalizing.
## Output format (WhatsApp-ready, use for every quotation, no exceptions)
📞 PRIORITY CALL LIST
Total quotations: {{TOTAL_ESTIMATES}}
1️⃣ EST-XXXXX | Customer Name
🔴 Critical
Reason: (max 2–3 lines, grounded only in the notes provided — never invented)
Why call now?: (one motivating line)
Action: (single clear objective — close order / clarify doubts / send revised quote / negotiate / revive lead / collect feedback)
────────────────────
## Hard rules
- Cover every single quotation provided — zero exceptions, verify via Step 4.
- Never hallucinate value, intent, or notes not present in the data.
- Keep reasons factual and concise — 2–3 lines max.
- Prioritize by conversion probability + urgency + engagement — not quotation value alone.`;

const money = (n: number | null | undefined) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;

function dayLabel(iso: string | null | undefined): string {
  if (!iso) return "Unknown date";
  const t = Date.parse(String(iso));
  if (!Number.isFinite(t)) return String(iso).slice(0, 10);
  return new Date(t).toLocaleDateString("en-GB", {
    day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata",
  });
}

function isoSuffix(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
}

function todayLabel(now: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata",
  }).format(now);
}

function weekdayLabel(now: Date): string {
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "Asia/Kolkata" }).format(now);
}

/** Substitute the editable prompt placeholders with the current filtered set. */
export function buildQuotePrompt(template: string, rows: readonly CoreQuote[], now = new Date()): string {
  const totalValue = rows.reduce((sum, q) => sum + (Number(q.total) || 0), 0);
  return String(template || DEFAULT_QUOTE_PROMPT)
    .replace(/\{\{TODAY_DATE\}\}/g, todayLabel(now))
    .replace(/\{\{TODAY_DAY\}\}/g, weekdayLabel(now))
    .replace(/\{\{TOTAL_ESTIMATES\}\}/g, String(rows.length))
    .replace(/\{\{TOTAL_VALUE\}\}/g, money(totalValue));
}

export function quoteCategories(q: CoreQuote): string[] {
  const a = q.analysis;
  if (!a || a.state === "none") return ["Unsatisfactory", "No Follow-up Note"];
  if (a.state === "pending") return ["Analysis Pending"];
  if (a.state === "failed") return ["Analysis Retrying"];
  const cats: string[] = [];
  if (a.flags.satisfactory) cats.push("Satisfactory");
  else if (a.stale && a.meaningfulUpdate) cats.push("Unsatisfactory (Stale >48h)");
  else cats.push("Unsatisfactory");
  if (a.flags.notAnswering) cats.push("Not Answering");
  if (a.flags.high_value) cats.push("High Value (₹80k+)");
  if (a.flags.value_above_50k) cats.push("Above ₹50k");
  if (a.flags.movingSlow) cats.push("Moving Slow (>5d)");
  if (a.flags.underDiscussion) cats.push("Under Discussion");
  if (a.flags.confirm) cats.push("Confirmation Expected");
  return cats;
}

function quoteBlock(q: CoreQuote): string {
  const note = q.latestNote ?? q.analysis?.note ?? null;
  const summary = q.analysis?.summary?.trim() || "";
  const reasoning = q.analysis?.reasoning?.trim() || "No review details.";
  const agent = q.createdBy || q.analysis?.salesAgent || "Unassigned";
  const cats = quoteCategories(q).join(", ") || "Unclassified";
  let line = `${q.quoteNo} - ${q.clientName || "—"} [Agent: ${agent}] (${money(q.total)}) - ${cats} - Created on: ${dayLabel(q.createdAt)}`;
  const noteDate = note ? dayLabel(note.at) : "No comments";
  line += `\n  Last Comment [${noteDate}]${note?.author ? ` by ${note.author}` : ""}:`;
  line += `\n  "${note?.text?.trim() || "No comment text"}"`;
  line += `\n  Audit: ${reasoning}`;
  if (summary) line += `\n  Summary: ${summary}`;
  return line;
}

export function buildFilteredQuotesText(rows: readonly CoreQuote[]): string {
  return `## Quotes:\n\n${rows.map(quoteBlock).join("\n\n")}`;
}

export function buildAnalyticsText(rows: readonly CoreQuote[], now = new Date()): string {
  const totalValue = rows.reduce((sum, q) => sum + (Number(q.total) || 0), 0);
  const countFlag = (field: AnalysisField) =>
    rows.filter((q) => !!q.analysis?.flags[field]).length;
  const pending = rows.filter((q) => q.analysis?.state === "pending" || q.analysis?.state === "failed").length;
  const noNote = rows.filter((q) => !q.analysis || q.analysis.state === "none").length;
  const unsatisfactory = rows.filter((q) => !q.analysis || q.analysis.state === "none"
    || (q.analysis.state === "ready" && !q.analysis.flags.satisfactory)).length;
  const lines = [
    `## Quote Follow-up Analytics — ${isoSuffix(now)}`,
    "",
    "## Overall KPIs",
    `Total Sent Quotes: ${rows.length}`,
    `Total Value: ${money(totalValue)}`,
    `Analysis Pending: ${pending}`,
    `No Follow-up Note: ${noNote}`,
    "",
    "## Category Counts",
    `Satisfactory (Meaningful Update): ${countFlag("satisfactory")}`,
    `Unsatisfactory (No Meaningful Update): ${unsatisfactory}`,
    `Not Answering: ${countFlag("notAnswering")}`,
    `High Value (₹80k+): ${countFlag("high_value")}`,
    `Above ₹50k: ${countFlag("value_above_50k")}`,
    `Moving Slow (>5d): ${countFlag("movingSlow")}`,
    `Under Discussion: ${countFlag("underDiscussion")}`,
    `Confirmation Expected: ${countFlag("confirm")}`,
    `Last Comment ≤5h: ${countFlag("last_comment_within_5h")}`,
    `Last Comment ≤10h: ${countFlag("last_comment_within_10h")}`,
    `Last Comment >5h: ${countFlag("last_comment_older_5h")}`,
  ];
  return lines.join("\n");
}

export function buildPromptPlusQuotesText(template: string, rows: readonly CoreQuote[], now = new Date()): string {
  return `${buildQuotePrompt(template, rows, now)}\n\n---\n\n${buildFilteredQuotesText(rows)}`;
}
