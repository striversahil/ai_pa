// What a person, form or webhook supplies when starting a workflow. Values reach the steps as
// {{input.<name>}}, the same names a parent workflow passes to a child.
// mirror: founder-os_frontend/src/integrations/workflow-triggers.ts StartField
import { requireInput as check } from '../ap-flow/messaging/pure';
import type { Data,Step } from './registry';

export const INPUT_TYPES=['text','long','number','date','boolean','choice'];
/** A workflow that starts without any CRM record. */
export const recordFree=(t:Step)=>t.source==='input';
/** Started by a call, a person or another workflow, never by the minute check.
 * mirror: founder-os_frontend/src/integrations/workflow-triggers.ts STARTED_ELSEWHERE */
export const STARTED_ELSEWHERE=['webhook','form','called','custom'];
export const EVENT_NAME=/^[a-z][a-z0-9_.-]{1,59}$/;
/** The trigger's line in a run or test. */
export const startedText=(t:Step,data:Data)=>!recordFree(t)?`${t.source} ${t.mode}`:t.mode==='schedule'?`Started on schedule · ${data.slot} IST`:
  t.mode==='called'?'Called by another workflow':t.mode==='custom'?`Event received · ${t.eventName}`:
  t.mode==='webhook'?'Started by a webhook call':t.mode==='form'?`Form sent by ${data['input.submittedBy']||'a colleague'}`:'Started manually';
const accepts=(t:Step):Data[]=>Array.isArray(t.accepts)?t.accepts:[];
const named=(f:Data)=>String(f.label||f.name);
const choices=(f:Data)=>String(f.options||'').split(/[,\n]/).map(s=>s.trim()).filter(Boolean);
/** Filled in by the server on every form submission, so nobody can sign as someone else. */
const SUBMITTER='submittedBy';

export function validateInputs(t:Step) {
  if(recordFree(t)) check(['manual','schedule',...STARTED_ELSEWHERE].includes(t.mode),'A workflow without a CRM record starts manually, on a schedule, by webhook, by form, from another workflow or on a custom event');
  else check(!STARTED_ELSEWHERE.includes(t.mode),'This kind of trigger does not start from a CRM record');
  check(t.mode!=='custom'||EVENT_NAME.test(String(t.eventName||'')),'Name the event with small letters, numbers, dots, - or _, such as order.paid');
  check(!recordFree(t)||t.mode!=='schedule'||!accepts(t).length,'A schedule cannot ask for values');
  check(t.accepts===undefined||Array.isArray(t.accepts)&&t.accepts.length<=20,'Ask for up to 20 fields');
  const names=accepts(t).map(f=>f?.name);
  check(names.every(n=>/^[a-zA-Z]\w{0,40}$/.test(String(n||'')))&&new Set(names).size===names.length,
    'Give every start field its own name, using letters, numbers and _');
  check(accepts(t).every(f=>INPUT_TYPES.includes(f.type||'text')),'Choose a type for every start field');
  check(accepts(t).every(f=>f.type!=='choice'||choices(f).length>=2&&choices(f).length<=50),'List 2–50 choices, separated by commas');
  check([t.eventPath,...accepts(t).map(f=>f.path)].every(p=>p===undefined||typeof p==='string'&&p.length<=200),'Shorten the path to the value (200 characters at most)');
  if(t.mode!=='form') return;
  check(accepts(t).length,'Add at least one field to the form');
  check(!names.includes(SUBMITTER),`${SUBMITTER} is filled in automatically; use another field name`);
  for(const [key,name,max] of [['formTitle','title',120],['formText','description',2000],['formButton','button text',40],['formDone','thank-you message',500]] as const)
    check(t[key]===undefined||typeof t[key]==='string'&&t[key].length<=max,`The form ${name} can have up to ${max} characters`);
}
const askedNames=(t:Step)=>accepts(t).map(f=>String(f.name));
/** Every {{input.<name>}} a step may use. */
export function inputNames(t:Step):string[] { return [...askedNames(t),...(t.mode==='form'?[SUBMITTER]:[])]; }

function read(f:Data,raw:unknown) {
  const text=String(raw??'').trim();
  if(f.type==='number') { const n=Number(text);check(text&&Number.isFinite(n),`${named(f)} must be a number`);return n; }
  if(f.type==='boolean') { check(['true','false'].includes(text),`${named(f)} must be yes or no`);return text==='true'; }
  if(f.type==='date') {
    const at=new Date(text+'T00:00:00Z');
    check(/^\d{4}-\d{2}-\d{2}$/.test(text)&&!Number.isNaN(+at)&&at.toISOString().startsWith(text),`${named(f)} must be a date`);
    return text;
  }
  if(f.type==='choice') check(choices(f).includes(text),`Choose one of the options for ${named(f)}`);
  check(text.length<=(f.type==='long'?10000:2000),`${named(f)} is too long`);
  return text;
}
export const inputVars=(values:Data):Data=>Object.fromEntries(Object.entries(values).map(([k,v])=>['input.'+k,v]));

/** Checked values for a real run. Examples are never used here. */
export function startInput(t:Step,values:unknown):Data {
  check(values===undefined||values&&typeof values==='object'&&!Array.isArray(values),'Invalid start values');
  const given=(values||{}) as Data,out:Data={};
  const unknown=Object.keys(given).find(k=>!askedNames(t).includes(k));
  check(!unknown,`This workflow does not ask for ${String(unknown).slice(0,40)}`);
  for(const f of accepts(t)) {
    const blank=String(given[f.name]??'').trim()==='';
    check(!blank||!f.required,`Enter ${named(f)}`);
    if(!blank) out[f.name]=read(f,given[f.name]);
  }
  return inputVars(out);
}
/** What a calling step must pass, checked when the caller is published. */
export function checkCall(t:Step,inputs:Data[],title:string) {
  const given=inputs.filter(i=>String(i?.value??'').trim()).map(i=>String(i.name));
  const unknown=given.find(k=>!askedNames(t).includes(k)),missing=accepts(t).find(f=>f.required&&!given.includes(f.name));
  check(!unknown,`“${title}” does not take ${String(unknown).slice(0,40)}`);
  check(!missing,`“${title}” needs a value for ${missing&&named(missing)}`);
}
/** Examples fill a test run; test data typed in the console wins. */
export function testInputs(t:Step,given:unknown):Data {
  const out:Data={};
  for(const f of accepts(t)) if(String(f.example??'').trim()) { try { out[f.name]=read(f,f.example); } catch { out[f.name]=f.example; } }
  const typed:Data={...(given&&typeof given==='object'&&!Array.isArray(given)?given:{})};
  for(const f of accepts(t)) if(['number','boolean'].includes(f.type)&&typeof typed[f.name]==='string') { try { typed[f.name]=read(f,typed[f.name]); } catch { /* shown as typed */ } }
  return inputVars({...(t.mode==='form'?{[SUBMITTER]:'Example person'}:{}),...out,...typed});
}
