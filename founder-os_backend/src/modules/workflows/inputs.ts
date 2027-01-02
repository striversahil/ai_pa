// What a person types when starting a workflow. Values reach the steps as
// {{input.<name>}}, the same names a parent workflow passes to a child.
// mirror: founder-os_frontend/src/integrations/workflow-triggers.ts StartField
import { requireInput as check } from '../ap-flow/messaging/pure';
import type { Data,Step } from './registry';

export const INPUT_TYPES=['text','number','date','boolean'];
/** A workflow that starts without any CRM record. */
export const recordFree=(t:Step)=>t.source==='input';
/** The trigger's line in a run or test. */
export const startedText=(t:Step,data:Data)=>!recordFree(t)?`${t.source} ${t.mode}`:t.mode==='schedule'?`Started on schedule · ${data.slot} IST`:'Started manually';
const accepts=(t:Step):Data[]=>Array.isArray(t.accepts)?t.accepts:[];
const named=(f:Data)=>String(f.label||f.name);

export function validateInputs(t:Step) {
  if(recordFree(t)) check(['manual','schedule'].includes(t.mode),'A workflow without a CRM record starts manually or on a schedule');
  check(!recordFree(t)||t.mode==='manual'||!accepts(t).length,'A schedule cannot ask for values');
  check(t.accepts===undefined||Array.isArray(t.accepts)&&t.accepts.length<=20,'Ask for up to 20 fields');
  const names=accepts(t).map(f=>f?.name);
  check(names.every(n=>/^[a-zA-Z]\w{0,40}$/.test(String(n||'')))&&new Set(names).size===names.length,
    'Give every start field its own name, using letters, numbers and _');
  check(accepts(t).every(f=>INPUT_TYPES.includes(f.type||'text')),'Choose a type for every start field');
}
export function inputNames(t:Step):string[] { return accepts(t).map(f=>String(f.name)); }

function read(f:Data,raw:unknown) {
  const text=String(raw??'').trim();
  if(f.type==='number') { const n=Number(text);check(text&&Number.isFinite(n),`${named(f)} must be a number`);return n; }
  if(f.type==='boolean') { check(['true','false'].includes(text),`${named(f)} must be yes or no`);return text==='true'; }
  if(f.type==='date') {
    const at=new Date(text+'T00:00:00Z');
    check(/^\d{4}-\d{2}-\d{2}$/.test(text)&&!Number.isNaN(+at)&&at.toISOString().startsWith(text),`${named(f)} must be a date`);
    return text;
  }
  check(text.length<=2000,`${named(f)} is too long`);
  return text;
}
export const inputVars=(values:Data):Data=>Object.fromEntries(Object.entries(values).map(([k,v])=>['input.'+k,v]));

/** Checked values for a real run. Examples are never used here. */
export function startInput(t:Step,values:unknown):Data {
  check(values===undefined||values&&typeof values==='object'&&!Array.isArray(values),'Invalid start values');
  const given=(values||{}) as Data,out:Data={};
  const unknown=Object.keys(given).find(k=>!inputNames(t).includes(k));
  check(!unknown,`This workflow does not ask for ${String(unknown).slice(0,40)}`);
  for(const f of accepts(t)) {
    const blank=String(given[f.name]??'').trim()==='';
    check(!blank||!f.required,`Enter ${named(f)}`);
    if(!blank) out[f.name]=read(f,given[f.name]);
  }
  return inputVars(out);
}
/** Examples fill a test run; test data typed in the console wins. */
export function testInputs(t:Step,given:unknown):Data {
  const out:Data={};
  for(const f of accepts(t)) if(String(f.example??'').trim()) { try { out[f.name]=read(f,f.example); } catch { out[f.name]=f.example; } }
  return inputVars({...out,...(given&&typeof given==='object'&&!Array.isArray(given)?given:{})});
}
