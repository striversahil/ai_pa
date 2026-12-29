// core-quote/analysis.ts — AI pass for the Quotes follow-up analyzer.
//
// Runs off the write path (waitUntil after a comment/send) and from the cron
// drain for historical sent quotes/retries. It reads the latest human note,
// claims its version, asks the one AI gateway for the strict verdict + summary,
// then stores the result. Any provider error leaves noteId untouched so the
// same note retries with backoff and never produces a fake unsatisfactory flag.
import { getGateway } from '../../shared/ai-gateway';
import { resolveAiChain } from '../../shared/intake-chain';
import { broadcastToEnv } from '../ops/live';
import { getQuote, listComments } from './store';
import {
  claimQuoteAnalysis, latestHumanNote, listQuoteAnalysisCandidates, readQuoteAnalysis,
  saveQuoteAnalysisFailure, saveQuoteAnalysisSuccess,
} from './analysis-store';
import {
  buildQuoteAnalysisInput, normalizeQuoteAnalysisAi, QUOTE_ANALYSIS_SYSTEM,
} from './analysis-prompt';
import type { QuoteNotePreview } from './analysis-pure';

export interface AnalyzeResult {
  status: 'analyzed' | 'failed' | 'skipped';
  reason?: string;
}

async function askGateway(env: any, userInput: string, sessionKey: string): Promise<{ raw: any; model: string }> {
  const chain = await resolveAiChain(env as Record<string, unknown>, undefined, sessionKey);
  if (!chain.length) throw new Error('No AI provider configured');
  const gateway = getGateway(env as Record<string, unknown>);
  let lastErr: unknown = null;
  for (const leg of chain) {
    try {
      const raw = await gateway.completeJsonStream<any>({
        messages: [
          { role: 'system', content: QUOTE_ANALYSIS_SYSTEM },
          { role: 'user', content: userInput },
        ],
        temperature: 0,
        json: true,
        provider: leg.provider,
        ...(leg.model ? { model: leg.model } : {}),
        timeoutMs: 60_000,
        ttftMs: 30_000,
        totalTimeoutMs: 70_000,
        maxAttempts: 1,
        reasoningOff: true,
        sessionKey,
      });
      if (raw && typeof raw === 'object') return { raw, model: leg.model || leg.provider };
      lastErr = new Error('AI analysis returned an empty answer');
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr ?? 'AI analysis failed'));
}

/** Analyze one sent quotation when its latest note has no verdict yet. */
export async function analyzeQuoteIfNeeded(
  env: any, quoteId: string, opts: { now?: number } = {},
): Promise<AnalyzeResult> {
  const db = env?.DB;
  if (!db?.prepare || !quoteId) return { status: 'skipped', reason: 'no-db' };
  const now = opts.now ?? Date.now();
  try {
    const quote = await getQuote(db, quoteId);
    if (!quote || quote.status !== 'sent') return { status: 'skipped', reason: 'not-sent' };
    const comments = await listComments(quoteId);
    const latest = latestHumanNote(comments);
    if (!latest) return { status: 'skipped', reason: 'no-note' };
    const existing = await readQuoteAnalysis(db, quoteId);
    if (existing?.noteId === latest.id) return { status: 'skipped', reason: 'current' };

    const claim = await claimQuoteAnalysis(db, quoteId, latest.id, now);
    if (!claim.claimed) return { status: 'skipped', reason: 'claimed' };

    try {
      const history: QuoteNotePreview[] = comments
        .filter((c) => c.kind === 'note' && String(c.text ?? '').trim())
        .slice(0, 20)
        .map((c) => ({ id: c.id, author: c.author || '', text: c.text, at: c.at, nextFollowUpAt: c.nextFollowUpAt || '' }));
      const userInput = buildQuoteAnalysisInput({
        clientName: quote.clientName || 'Client',
        total: Number(quote.total) || 0,
        createdAt: quote.createdAt,
        latestNote: latest,
        history,
        now,
      });
      const { raw, model } = await askGateway(env, userInput, `quote-analysis:${quoteId}`);
      const result = normalizeQuoteAnalysisAi(raw, latest, now);
      const saved = await saveQuoteAnalysisSuccess(db, quoteId, latest.id, result, model, now);
      if (saved) {
        broadcastToEnv(env, 'core-quotes', { action: 'analysis', id: quoteId });
        return { status: 'analyzed' };
      }
      return { status: 'skipped', reason: 'superseded' };
    } catch (e) {
      await saveQuoteAnalysisFailure(db, quoteId, latest.id, e, claim.attempts, now);
      broadcastToEnv(env, 'core-quotes', { action: 'analysis', id: quoteId });
      return { status: 'failed', reason: String((e as any)?.message ?? e).slice(0, 160) };
    }
  } catch (e) {
    return { status: 'failed', reason: String((e as any)?.message ?? e).slice(0, 160) };
  }
}

/** Cron fallback: backfill historical sent quotes and retry failed notes. */
export async function drainQuoteAnalysis(
  env: any, opts: { limit?: number; now?: number } = {},
): Promise<{ candidates: number; analyzed: number; failed: number; skipped: number }> {
  const db = env?.DB;
  const now = opts.now ?? Date.now();
  const out = { candidates: 0, analyzed: 0, failed: 0, skipped: 0 };
  if (!db?.prepare) return out;
  const candidates = await listQuoteAnalysisCandidates(db, now, opts.limit ?? 2);
  out.candidates = candidates.length;
  for (const c of candidates) {
    const r = await analyzeQuoteIfNeeded(env, c.quoteId, { now });
    if (r.status === 'analyzed') out.analyzed += 1;
    else if (r.status === 'failed') out.failed += 1;
    else out.skipped += 1;
  }
  return out;
}
