import { requireInput as check } from '../ap-flow/messaging/pure';
import type { Data,Step } from './engine';

export function labelsOf(n:Step) {
  return String(n.labels||'').split(',').map(s=>s.trim()).filter(Boolean);
}
export function outputNames(n:Step) {
  return String(n.outputFields||'').split(',').map(s=>s.trim()).filter(Boolean);
}
export function aiOptions(n:Step) {
  return { operation:n.operation, labels:labelsOf(n), outputFields:outputNames(n) };
}
export function flattenAi(id:string,value:Data):Data {
  const out:Data = {};
  for (const [k,v] of Object.entries(value||{})) out[`ai.${id}.${k}`]=v;
  return out;
}
export function validateAiResult(n:Step,value:Data):Data {
  const op = n.operation;
  if (!value || typeof value!=='object') throw new Error('AI returned no structured output');
  if (op==='classify' || op==='decide') {
    const label = String(value.label??value.answer??'').trim();
    check(labelsOf(n).includes(label),`AI label not allowed: ${label.slice(0,40)}`);
    const confidence = Number(value.confidence);
    return {label,confidence:Number.isFinite(confidence)?Math.max(0,Math.min(1,confidence)):0};
  }
  if (op==='extract') {
    const out:Data = {};
    const values = value.values && typeof value.values==='object' ? value.values : value;
    for (const name of outputNames(n)) {
      const v = values[name];
      out[name] = v==null?'':String(typeof v==='object'?JSON.stringify(v):v).slice(0,500);
    }
    return out;
  }
  const text = String(value.text??value.summary??'').trim().slice(0,4000);
  check(text,'AI returned empty text');
  return {text};
}
