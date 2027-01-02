import { requireInput as check } from '../ap-flow/messaging/pure';
import { recordAssignmentException } from '../ops/exceptions';
import { interpolate } from './expressions';
import type { Data,Step } from './engine';

export const RECIPIENT_MODES = ['explicit','field','assignee','actor','salesperson','manager','head',
  'owner','recordOwner','taskAssignee','department','departmentHead','role','team','management','region'];
export function recipient(n:Step,data:Data) {
  if(n.recipient==='field') return interpolate(n.employeePath,data);
  if(n.recipient==='assignee'||n.recipient==='taskAssignee') return data.assigneeId;
  if(n.recipient==='actor') return data.event?.actorId||data.actorId;
  if(n.recipient==='salesperson') return data.salesperson;
  if(n.recipient==='manager'||n.recipient==='head'||n.recipient==='departmentHead') return data[n.recipient==='head'?'headId':'managerId']||data.assigneeId;
  if(n.recipient==='owner'||n.recipient==='recordOwner') return data.ownerId||data.assigneeId||data.salesperson;
  if(n.recipient==='region') return data.regionManagerId||data.region;
  if(n.recipient==='department'||n.recipient==='team'||n.recipient==='role'||n.recipient==='management') return n.department||n.role||n.team||n.managementEmployee||n.employee;
  return n.employee;
}

async function tryAll(db:any,sql:string,...binds:unknown[]) {
  try { return (await db.prepare(sql).bind(...binds).all()).results as Data[]; } catch { return []; }
}
async function manager(db:any,id:string,head:boolean) {
  if(!head) {
    const lines=await tryAll(db,`SELECT DISTINCT managerId id FROM core_report_line WHERE employeeId=? AND type='DIRECT'
      AND julianday(validFrom)<=julianday('now') AND (validTo IS NULL OR julianday(validTo)>julianday('now'))`,id);
    if(lines.length) return lines;
  }
  // Match the assigned chart title, never an arbitrary first member of a team.
  return tryAll(db,`SELECT DISTINCT target.id FROM HumanResourcesMember m
    JOIN OrgChartPosition p ON lower(trim(p.title))=lower(trim(m.designation)) AND p.active=1
    JOIN OrgChartPosition q ON ${head?"q.isHead=1 AND q.department=p.department":"q.id=p.reportsToId"} AND q.active=1
    JOIN HumanResourcesMember target ON lower(trim(target.designation))=lower(trim(q.title))
    WHERE m.id=? AND target.active=1 AND target.deleted=0 AND target.id!=m.id`,id);
}
async function membersFor(db:any,mode:string,value:string,n:Step,data:Data):Promise<Data[]> {
  if(mode==='department'||mode==='team') {
    const dept=String(value||n.department||'').trim();
    const direct=await tryAll(db,`SELECT DISTINCT d.employeeId id FROM core_emp_dept d
      WHERE d.departmentId=? AND (d.validTo IS NULL OR d.validTo='')`,dept);
    if(direct.length) return direct;
    // Fall back to the org chart: employees whose assigned title belongs to the department.
    const title=await tryAll(db,`SELECT DISTINCT m.id FROM HumanResourcesMember m
      JOIN OrgChartPosition p ON lower(trim(p.title))=lower(trim(m.designation)) AND p.active=1
      WHERE (p.department=? OR p.id=?) AND m.active=1 AND m.deleted=0`,dept,dept);
    if(title.length) return title;
    // Team by reporting line when no department was configured.
    if(data.assigneeId) {
      const peers=await tryAll(db,`SELECT DISTINCT employeeId id FROM core_report_line WHERE managerId=?`,data.assigneeId);
      if(peers.length) return peers;
    }
    return [];
  }
  if(mode==='role') {
    const role=String(value||n.role||'').trim();
    const byLink=await tryAll(db,`SELECT DISTINCT m.id FROM HumanResourcesMember m
      JOIN core_user_link l ON l.employeeId=m.id
      JOIN auth_user_role r ON r.userId=l.authUserId
      WHERE r.roleKey=? AND m.active=1 AND m.deleted=0`,role);
    if(byLink.length) return byLink;
    return tryAll(db,`SELECT DISTINCT m.id FROM HumanResourcesMember m
      JOIN auth_user u ON lower(u.email)=lower(coalesce(nullif(m.loginEmail,''),m.email))
      JOIN auth_user_role r ON r.userId=u.id
      WHERE r.roleKey=? AND m.active=1 AND m.deleted=0`,role);
  }
  if(mode==='region') {
    return tryAll(db,`SELECT DISTINCT m.id FROM HumanResourcesMember m
      JOIN SalesRegion r ON r.managerEmployeeId=m.id WHERE (r.code=? OR r.id=? OR lower(r.name)=lower(?))`,value,value,value);
  }
  // Management: configured explicit member first; otherwise department head or reporting head.
  if(n.managementEmployee) return [{id:n.managementEmployee}];
  if(value) {
    const found=await tryAll(db,`SELECT id FROM HumanResourcesMember WHERE (id=? OR lower(email)=lower(?) OR lower(name)=lower(?)) AND active=1 AND deleted=0`,value,value,value);
    if(found.length) return found;
  }
  if(data.assigneeId) return manager(db,data.assigneeId,true);
  return tryAll(db,`SELECT id FROM HumanResourcesMember WHERE active=1 AND deleted=0 AND lower(designation) LIKE '%director%' LIMIT 2`);
}

export async function resolveRecipient(env:any,n:Step,data:Data,run?:Data) {
  const db=env.DB,mode=n.recipient;
  if(!mode||mode==='explicit') return n.employee;
  try {
    let id=recipient(n,data);
    const dynamic=['manager','head','departmentHead'].includes(mode);
    if(!dynamic) check(id,`Missing ${mode} recipient`);
    if(dynamic) {
      const matches=await manager(db,String(data.assigneeId||id),mode!=='manager');
      check(matches.length===1,`No unique ${mode} for ${data.assigneeId||id}`);
      id=matches[0].id;
    }
    if(['department','team','role','region','management'].includes(mode)) {
      const members=await membersFor(db,mode,String(id||''),n,data);
      const unique=[...new Set(members.map(m=>m.id).filter(Boolean))];
      check(unique.length===1,unique.length?`Ambiguous ${mode} recipient (${unique.length} matches) — set an explicit member`:`No ${mode} recipient found`);
      id=unique[0];
    }
    // Team may resolve to several members; callers that need a single recipient
    // get a clear assignment exception rather than silently choosing one.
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
