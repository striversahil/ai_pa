import { requireInput as check } from '../ap-flow/messaging/pure';
import { recordAssignmentException } from '../ops/exceptions';
import { interpolate } from './expressions';
import type { Data,Step } from './engine';

export function recipient(n:Step,data:Data) {
  if(n.recipient==='field') return interpolate(n.employeePath,data);
  if(n.recipient==='assignee') return data.assigneeId;
  if(n.recipient==='actor') return data.event?.actorId;
  if(n.recipient==='salesperson') return data.salesperson;
  if(n.recipient==='manager'||n.recipient==='head') return data[n.recipient+'Id'];
  return n.employee;
}

async function manager(db:any,id:string,head:boolean) {
  if(!head) {
    const lines=await db.prepare(`SELECT DISTINCT managerId id FROM core_report_line WHERE employeeId=? AND type='DIRECT'
      AND julianday(validFrom)<=julianday('now') AND (validTo IS NULL OR julianday(validTo)>julianday('now'))`).bind(id).all();
    if(lines.results.length) return lines.results;
  }
  // Match the assigned chart title, never an arbitrary first member of a team.
  return (await db.prepare(`SELECT DISTINCT target.id FROM HumanResourcesMember m
    JOIN OrgChartPosition p ON lower(trim(p.title))=lower(trim(m.designation)) AND p.active=1
    JOIN OrgChartPosition q ON ${head?"q.isHead=1 AND q.department=p.department":"q.id=p.reportsToId"} AND q.active=1
    JOIN HumanResourcesMember target ON lower(trim(target.designation))=lower(trim(q.title))
    WHERE m.id=? AND target.active=1 AND target.deleted=0 AND target.id!=m.id`).bind(id).all()).results;
}

export async function resolveRecipient(env:any,n:Step,data:Data,run?:Data) {
  const db=env.DB,mode=n.recipient;
  if(!mode||mode==='explicit') return n.employee;
  try {
    const value=['manager','head'].includes(mode)?data.assigneeId:recipient(n,data);
    check(value,`Missing ${mode} recipient`);
    let id=value;
    if(['manager','head'].includes(mode)) {
      const matches=await manager(db,value,mode==='head');
      check(matches.length===1,`No unique ${mode} for ${value}`);
      id=matches[0].id;
    }
    const {results}=await db.prepare(`SELECT DISTINCT m.id FROM HumanResourcesMember m
      LEFT JOIN core_user_link l ON l.employeeId=m.id
      JOIN auth_user u ON u.id=l.authUserId OR lower(u.email)=lower(coalesce(nullif(m.loginEmail,''),m.email))
      WHERE m.active=1 AND m.deleted=0 AND u.email!='' AND
      ${mode==='actor'?'u.id=?':mode==='salesperson'?'? IN (m.id,u.id,m.name,m.email,m.loginEmail)':'m.id=?'}`).bind(id).all();
    check(results.length===1,`Missing or ambiguous ${mode} login`);
    return results[0].id;
  } catch(error:any) {
    if(run) await recordAssignmentException(env,{logId:run.id,entityId:run.ref,entityType:'workflow',reason:error.message});
    throw error;
  }
}
