// delegation-peer.test.mjs — Guard: anyone may delegate to anyone.
//
// Locks the peer-delegation decisions:
//   · POST /api/delegation/tasks routes non-HR callers with an assignee to
//     createDelegatedTask (origin `self` for self, `peer` for anyone else);
//   · the creator owns content edits + delete (isTaskCreator, with a legacy
//     fallback for self tasks predating createdByMemberId);
//   · the assignee is limited to status + remark on non-created tasks;
//   · non-managers only ever read tasks assigned to them or delegated by them;
//   · taskJson + TaskOrigin carry the `peer` origin end to end.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile, bundleWorkerToFile, BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';
import { insertRow, sqliteD1 } from './_sqlite-d1.mjs';

const be = join(BACKEND_DIR, 'src');
const read = (p) => readFileSync(join(be, p), 'utf8');
const readFe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');

const taskJson = await import(pathToFileURL(bundleToFile(join(be, 'automations/human-resources/task-json.ts'))).href);
const delegationFe = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'hr/delegation.ts'), { alias: { '@': FRONTEND_SRC } })).href);
const delegationSvc = await import(pathToFileURL(await bundleWorkerToFile([
  ['initD1', 'shared/prisma-d1.ts'],
  ['getDelegationBoard, createDelegatedTask', 'automations/human-resources/delegation.ts'],
])).href);

describe('peer delegation', () => {
  it('taskJson carries the peer origin instead of collapsing it to hr', () => {
    const base = { id: 't', assignedTo: null };
    assert.equal(taskJson.taskJson({ ...base, origin: 'peer' }, '2026-01-01', '').origin, 'peer');
    assert.equal(taskJson.taskJson({ ...base, origin: 'self' }, '2026-01-01', '').origin, 'self');
    assert.equal(taskJson.taskJson({ ...base, origin: 'hr' }, '2026-01-01', '').origin, 'hr');
    assert.equal(taskJson.taskJson({ ...base, origin: 'other' }, '2026-01-01', '').origin, 'hr');
  });

  it('content editing is creator-based, not self-origin-based', () => {
    const peer = { origin: 'peer', createdByMemberId: 'm1' };
    const hr = { origin: 'hr', createdByMemberId: null };
    const legacy = { origin: 'self', createdByMemberId: null };
    assert.equal(delegationFe.canEditContent(peer, 'm1'), true);
    assert.equal(delegationFe.canEditContent(peer, 'm2'), false);
    assert.equal(delegationFe.canEditContent(hr, 'm1'), false);
    assert.equal(delegationFe.canEditContent(legacy, 'm1'), false);
  });

  it('the delegation route delegates non-HR creates to the shared creator', () => {
    const route = read('worker/routes/delegation.ts');
    assert.match(route, /createDelegatedTask\(body \|\| \{\}, v\.me, actorLabel\(v\.me\)\)/);
    assert.doesNotMatch(route, /createSelfTask/);
  });

  it('the service creates peer tasks and scopes reads to involved rows', () => {
    const svc = read('automations/human-resources/delegation.ts');
    assert.match(svc, /origin: memberId === self\.selfId \? 'self' : 'peer'/);
    assert.match(svc, /createdByMemberId: self\.selfId/);
    assert.match(svc, /function isTaskCreator/);
    assert.match(svc, /where\.OR = \[\{ assignedToId: self\.selfId \}, \{ createdByMemberId: self\.selfId \}\]/);
    assert.match(svc, /You can only update tasks assigned to you or delegated by you/);
    assert.match(svc, /You can only remove tasks you delegated yourself/);
    assert.match(svc, /You can only read tasks assigned to you or delegated by you/);
  });

  it('TaskOrigin and the employee UI carry peer end to end', () => {
    assert.match(readFe('hr/types.ts'), /export type TaskOrigin = "hr" \| "self" \| "peer"/);
    const modal = readFe('components/human-resources/TaskFormModal.tsx');
    assert.match(modal, /"manager" \| "self" \| "peer"/);
    assert.match(modal, /\/api\/delegation\/tasks/);
    const view = readFe('components/delegation/DelegationView.tsx');
    assert.match(view, /mode=\{isManager \? "manager" : "peer"\}/);
    const myDay = readFe('components/delegation/MyDayPanel.tsx');
    assert.match(myDay, /Delegated by me/);
    const card = readFe('components/human-resources/TaskCard.tsx');
    assert.match(card, /task\.origin !== "hr"/);
  });
});

describe('delegation board identity payload', () => {
  it('returns selfId/selfName and both assigned + delegated tasks; a peer create is visible', async () => {
    const { sql, db } = sqliteD1([
      'HumanResourcesMember', 'HumanResourcesTask', 'HumanResourcesTaskLog',
      'HumanResourcesSalaryTemplate', 'HumanResourcesSalaryComponent', 'HumanResourcesShift', 'CacheGen', 'core_log',
    ]);
    delegationSvc.initD1({ DB: db });
    insertRow(sql, 'HumanResourcesMember', {
      id: 'm1', name: 'Asha', email: 'asha@x.com', loginEmail: 'asha@x.com',
      displayNameMode: 'legal', active: 1, deleted: 0, order: 0,
    });
    insertRow(sql, 'HumanResourcesMember', {
      id: 'm2', name: 'Ben', email: 'ben@x.com', loginEmail: 'ben@x.com',
      displayNameMode: 'legal', active: 1, deleted: 0, order: 1,
    });
    insertRow(sql, 'HumanResourcesTask', {
      id: 't1', title: 'HR task', assignedToId: 'm1', dueDate: '2026-12-28',
      priority: 'normal', status: 'pending', origin: 'hr', deleted: 0,
    });
    insertRow(sql, 'HumanResourcesTask', {
      id: 't2', title: 'Peer task', assignedToId: 'm2', dueDate: '2026-12-28',
      priority: 'normal', status: 'pending', origin: 'peer', createdByMemberId: 'm1', deleted: 0,
    });
    const me = { user: { email: 'asha@x.com', name: 'Asha' }, scopes: [] };
    const board = await delegationSvc.getDelegationBoard({ me, knownLogins: new Set(['asha@x.com']) });
    assert.equal(board.meta.linked, true);
    assert.equal(board.meta.isManager, false);
    assert.equal(board.meta.self.selfId, 'm1');
    assert.equal(board.meta.self.selfName, 'Asha');
    assert.deepEqual(board.tasks.map((t) => t.id).sort(), ['t1', 't2']);
    assert.equal(board.roster.length, 2, 'employees need the roster to delegate to anyone');
    const created = await delegationSvc.createDelegatedTask(
      { title: 'New peer task', assignedToId: 'm2', dueDate: '2026-12-28', priority: 'high' }, me, 'Asha',
    );
    assert.equal(created.origin, 'peer');
    assert.equal(created.assignedToId, 'm2');
    assert.equal(created.createdByMemberId, 'm1');
    const after = await delegationSvc.getDelegationBoard({ me, knownLogins: new Set(['asha@x.com']) });
    assert.equal(after.tasks.filter((t) => t.createdByMemberId === 'm1').length, 2);
  });
});
