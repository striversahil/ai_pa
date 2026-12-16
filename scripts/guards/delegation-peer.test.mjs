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
import { bundleToFile, BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const be = join(BACKEND_DIR, 'src');
const read = (p) => readFileSync(join(be, p), 'utf8');
const readFe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');

const taskJson = await import(pathToFileURL(bundleToFile(join(be, 'automations/human-resources/task-json.ts'))).href);
const delegationFe = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'hr/delegation.ts'), { alias: { '@': FRONTEND_SRC } })).href);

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
