// AI nodes reuse the single AI gateway chain (Setting ai:providers). Inputs are
// only the explicitly interpolated prompt fields; output is strict, bounded JSON.
import { getGateway } from '../../shared/ai-gateway';
import { resolveAiChain } from '../../shared/intake-chain';
import { interpolate,aiOptions,validateAiResult,type Data,type Step } from './engine';
import { requireInput as check } from '../ap-flow/messaging/pure';

export const AI_DAILY_LIMIT = 100;
export const AI_RUN_LIMIT = 10;
const SYSTEM = 'You are a workflow step inside a CRM. Return ONLY valid JSON for the requested shape. Never add markdown or commentary.';
function shape(n:Step) {
  const opt = aiOptions(n);
  if (n.operation==='classify'||n.operation==='decide') return `Return {"label":"one of: ${opt.labels.join(', ')}","confidence":0..1}.`;
  if (n.operation==='extract') return `Return {"values":{${opt.outputFields.map(f=>`"${f}":"string"`).join(',')}}}. Use empty string when absent.`;
  return 'Return {"text":"..."} with concise, professional text.';
}
function parseRaw(raw:unknown):Data {
  if (raw && typeof raw==='object' && !Array.isArray(raw)) return raw as Data;
  if (typeof raw==='string') {
    const cleaned = raw.trim().replace(/^```(?:json)?/i,'').replace(/```$/,'').trim();
    try {
      const parsed = JSON.parse(cleaned);
      if (parsed && typeof parsed==='object' && !Array.isArray(parsed)) return parsed;
    } catch { /* fall through */ }
  }
  throw Object.assign(new Error('AI returned no structured output'),{code:'schema'});
}
export async function runAi(env:Record<string,unknown>,n:Step,data:Data,run:Data) {
  const prompt = interpolate(n.prompt,data);
  check(prompt.trim().length>0 && prompt.length<=12000,'AI prompt is empty or too large');
  const chain = await resolveAiChain(env,undefined,`wf-${run.workflow}-${run.id}-${n.id}`);
  if (!chain.length) throw Object.assign(new Error('No AI provider configured'),{code:'no-provider'});
  const gateway = getGateway(env);
  let lastError: unknown;
  for (const leg of chain) {
    try {
      const raw = await gateway.completeJsonStream<any>({
        messages: [
          {role:'system',content:`${SYSTEM} ${shape(n)}`},
          {role:'user',content:prompt},
        ],
        temperature:0,
        json:true,
        provider:leg.provider,
        ...(leg.model?{model:leg.model}:{}),
        timeoutMs:30_000,
        ttftMs:15_000,
        totalTimeoutMs:40_000,
        maxAttempts:1,
        reasoningOff:true,
        sessionKey:`wf-${run.workflow}-${run.id}-${n.id}`,
      });
      let parsed:Data;
      try { parsed = parseRaw(raw); } catch (e:any) { throw Object.assign(e,{code:'schema'}); }
      const result = validateAiResult(n,parsed);
      return {result,model:leg.model||leg.provider};
    } catch (error:any) {
      if (error?.code==='schema') throw error;
      lastError = error;
    }
  }
  throw Object.assign(new Error(`AI call failed: ${String((lastError as any)?.message||lastError||'unknown').slice(0,120)}`),{code:'call'});
}
