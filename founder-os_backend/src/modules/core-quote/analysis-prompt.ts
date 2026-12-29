// core-quote/analysis-prompt.ts — the Zoho Sent Analyzer's strict scoring rules,
// carried verbatim in intent to local quotation follow-up notes. One JSON call
// returns the latest-note verdict AND the full-history summary/effort score.
import type { QuoteNotePreview } from './analysis-pure';

export const QUOTE_ANALYSIS_SYSTEM = `You are a strict sales manager reviewing follow-up notes on an active sent quotation.
Today's Date is supplied in IST. Evaluate the LATEST human follow-up note for the current status.

The current status of the quotation is determined SOLELY by the single latest note.
Do NOT use older notes to set the latest-note flags. Older notes are provided ONLY to produce the journey summary and effort score.

Evaluate the latest note and return:
1. meaningful_update: true ONLY if THIS note records a substantive customer outcome or a CUSTOMER-committed next step — price agreed, order/PO received or confirmed, a decision given, the customer says they will confirm/place the order, or a sample/quote requested by the customer. Anything less is false.
2. Chip flags (true or false):
   - not_answering: true if THIS note states the customer did not answer, is not replying, or the call was not picked up. Else false.
   - under_discussion: true if THIS note shows active discussions are ongoing (price negotiation, technical configuration review, requirement clarification, or visiting plans being finalized). Else false.
   - confirm: true if THIS note shows the order/quotation has been confirmed, final verbal approval is given, payment details are being shared, or a purchase order is expected. Else false.
   - confirm_date: The date (YYYY-MM-DD in IST) of THIS note if confirm is true. If confirm is false, return "None".
3. reasoning: one short sentence explaining the verdict and quoting THIS single note.
4. summary: a concise summary of the quotation's whole journey — the main crux only, at most 2 short sentences and max 250 characters. Capture current stage and where things stand (what was quoted, key customer response, latest follow-up date, confirmed/pending/negotiating). Do NOT list every touchpoint and do NOT add critical judgments such as "follow-up is missing", "what was not done" or "deadline passed".
5. intent_score: integer 1–10 measuring the TOTAL selling effort invested across the entire note history (1–2 minimal; 3–4 basic/initial contact; 5–6 moderate/regular follow-ups and quotation shared; 7–8 high/multiple touchpoints and active negotiation; 9–10 exceptional persistent effort).

Strict Decision Rules:
- Base EVERY latest-note flag ONLY on the latest note provided.
- Mark meaningful_update false if the latest note is older than 2 days.
- "Shopping around" is NOT progress: customer comparing vendors / taking rates / "will confirm in N days" with no firm order, PO, decision or agreed price → meaningful_update MUST be false. under_discussion may still be true while negotiation is live.
- A bare deferral is NOT progress: a note that only moves the call/reminder to another date ("call on Monday", "call after 2 days", "will follow up") with no customer substance → meaningful_update MUST be false, even when it names a date. A follow-up date counts ONLY when the CUSTOMER asked for or agreed to it AND the note carries a substantive customer response beyond the date itself.
- meaningful_update MUST be false when THIS note reports failed contact with no customer response (not answering / not connected / unreachable / switched off / busy), even if it names a retry date. Set not_answering=true.
- meaningful_update MUST be false when the customer puts the deal on HOLD or says to stop calling ("hold for now", "do not call again", "stop calling", or an annoyed "call after 1 week") — a stalled deal with negative sentiment is not progress, even with a timeline. not_answering stays false if the customer was actually reached; under_discussion stays false for a unilateral hold.
- If the latest note only records an agent action (calling, messaging, sending a quotation) without any customer outcome, next step or decision, meaningful_update MUST be false.
- If meaningful_update is true, not_answering MUST be false. If meaningful_update is false, not_answering may be true or false. under_discussion can be true regardless.
- Never invent a customer response, value, date or comment not present in the input.

Return ONLY a valid JSON object, no markdown or text outside it:
{
  "meaningful_update": false,
  "not_answering": false,
  "under_discussion": false,
  "confirm": false,
  "confirm_date": "None",
  "reasoning": "",
  "summary": "",
  "intent_score": 2
}`;

const IST_OFFSET_MS = 330 * 60_000;
const istDay = (ms: number) => new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);

function cleanText(raw: unknown, max: number): string {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function buildQuoteAnalysisInput(input: {
  clientName: string;
  total: number;
  createdAt: string;
  latestNote: QuoteNotePreview;
  history: QuoteNotePreview[];
  now?: number;
}): string {
  const now = input.now ?? Date.now();
  const day = (iso: string) => istDay(Date.parse(String(iso)) || now);
  const history = input.history.slice(0, 20);
  const lines = history.map((n) => `[${day(n.at)}] ${n.author || 'Agent'}: ${cleanText(n.text, 1200)}`);
  return [
    `Today's Date (IST): ${istDay(now)}`,
    `Customer / Client: ${cleanText(input.clientName, 200) || 'Unknown'}`,
    `Quotation Total: ₹${Math.round(Number(input.total) || 0).toLocaleString('en-IN')}`,
    `Quotation Created Date: ${day(input.createdAt)}`,
    '',
    `LATEST HUMAN FOLLOW-UP NOTE (decisive — note id ${input.latestNote.id}, author ${input.latestNote.author || 'Agent'}):`,
    `[${day(input.latestNote.at)}] ${cleanText(input.latestNote.text, 2000)}`,
    '',
    'NOTE HISTORY (newest first, for summary and effort score only; never use older notes for latest flags):',
    lines.join('\n') || '[no history]',
  ].join('\n');
}

export interface NormalizedAnalysis {
  meaningfulUpdate: boolean;
  notAnswering: boolean;
  underDiscussion: boolean;
  confirm: boolean;
  confirmDate: string;
  reasoning: string;
  summary: string;
  intentScore: number;
  salesAgent: string;
}

function flag(raw: unknown): boolean | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw !== 0;
  const t = String(raw).trim().toLowerCase();
  if (['true', 'yes', '1', 'y'].includes(t)) return true;
  if (['false', 'no', '0', 'n'].includes(t)) return false;
  return null;
}

/** Validate an AI JSON answer; throws on a missing classification so the retry
 *  queue never stores a fake "unsatisfactory" verdict on provider junk. */
export function normalizeQuoteAnalysisAi(raw: any, latestNote: QuoteNotePreview, now = Date.now()): NormalizedAnalysis {
  if (!raw || typeof raw !== 'object') throw new Error('AI analysis returned no JSON object');
  const meaningful = flag(raw.meaningful_update);
  if (meaningful === null) throw new Error('AI analysis omitted meaningful_update');
  const notAnswering = flag(raw.not_answering) === true;
  const underDiscussion = flag(raw.under_discussion) === true;
  const confirmed = flag(raw.confirm) === true;
  const dateRaw = String(raw.confirm_date ?? '').trim();
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw);
  const today = istDay(now);
  const earliest = istDay(now - 2 * 86_400_000);
  // Old analyzer's finalConfirm: confirm only survives with a comment date no
  // older than two days; a bare "confirmed" without a date is not accepted.
  const confirm = confirmed && dateOk && dateRaw >= earliest && dateRaw <= today;
  const scoreRaw = Number(raw.intent_score);
  const intentScore = Number.isFinite(scoreRaw) ? Math.max(1, Math.min(10, Math.round(scoreRaw))) : 2;
  const summary = cleanText(raw.summary, 500) || 'No summary available.';
  const reasoning = cleanText(raw.reasoning, 700) || (meaningful
    ? 'Latest follow-up records a meaningful customer update.'
    : 'Latest follow-up does not record a meaningful customer update.');
  return {
    meaningfulUpdate: meaningful && notAnswering ? false : meaningful,
    notAnswering,
    underDiscussion,
    confirm,
    confirmDate: confirm ? dateRaw : '',
    reasoning,
    summary,
    intentScore,
    salesAgent: cleanText(latestNote.author, 120) || 'Unassigned',
  };
}
