// "Moves from X to Y" triggers. core_log deliberately keeps no values, so small
// database triggers (migration 0311) record old and new values of these fields only.
import { requireInput as check } from '../ap-flow/messaging/pure';
import { STAGE_FIELDS,sources,type Data,type Source,type Step } from './registry';

const clean=(v:unknown)=>String(v??'').trim().toLowerCase();
/** A change trigger that names a value to move from or to. */
export const stageMove=(t:Step)=>t.mode==='changed'&&!!(clean(t.fromValue)||clean(t.toValue));
const offered=(source:string,field:string)=>Object.hasOwn(STAGE_FIELDS,source)&&STAGE_FIELDS[source].includes(field);

export function validateStageMove(t:Step) {
  if(!stageMove(t)) return;
  check(offered(t.source,t.field),'Choose a stage or status field to use From and To');
  check(clean(t.fromValue)!==clean(t.toValue),'From and To must be different');
  check(!t.includeCreated,'From and To cannot include newly created records');
}
export const moved=(t:Step,item:Data)=>[[t.fromValue,item.before],[t.toValue,item.after]].every(([want,got])=>!clean(want)||clean(want)===clean(got));
export async function stageMoves(db:any,t:Step,cursor:number,limit:number) {
  return (await db.prepare(`SELECT id pos,ref,'move:'||id eventId,"before","after",createdAt FROM hlp_workflow_stage_move
    WHERE source=? AND field=? AND id>? ORDER BY id LIMIT ?`).bind(t.source,t.field,cursor,limit).all()).results;
}
/** Values in use, to pick From and To from. */
export async function stageValues(db:any,source:string,field:string):Promise<string[]> {
  check(offered(source,field),'Choose a stage or status field');
  const {results}=await db.prepare(`SELECT DISTINCT ${field} v FROM ${sources[source as Source]} WHERE coalesce(${field},'')<>'' ORDER BY v LIMIT 60`).all();
  return results.map((r:Data)=>String(r.v));
}
