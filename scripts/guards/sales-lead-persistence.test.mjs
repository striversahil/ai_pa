// Guard: Sales Lead Engine view persistence + agent filter during search
// (founder ask 2026-12-18).
//
//  - Search, agent/source filters, stage lens, page and page size persist in
//    sessionStorage: opening an enquiry (compact ↔ expanded), pane switches and
//    other Sales tabs must not wipe the view.
//  - Searching keeps the agent (and source) filter usable and applies it to
//    BOTH local matches and the server-wide search (top-50 scoped).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const be = (...p) => readFileSync(join(BACKEND_DIR, ...p), 'utf8');

describe('Lead Engine list view persistence', () => {
  it('uses sessionStorage-backed state under a stable key', () => {
    const hook = fe('hooks', 'useSessionStorage.ts');
    assert.match(hook, /sessionStorage\.getItem/);
    assert.match(hook, /sessionStorage\.setItem/);
    const list = fe('components', 'EnquiryList.tsx');
    assert.match(list, /LEAD_VIEW_KEY = "lead_engine_view_v1"/);
    assert.match(list, /useSessionStorage<LeadListView>\(LEAD_VIEW_KEY/);
    // The filter keys live in the persisted object (not local useState).
    for (const key of ['searchQuery', 'agentFilter', 'sourceFilter', 'leadFilter', 'page', 'pageSize']) {
      assert.match(list, new RegExp(`${key}`), `${key} must be part of the persisted view`);
    }
    assert.doesNotMatch(list, /useState\("all"\)/);
  });

  it('page resets on filter changes without a mount effect wiping the restored page', () => {
    const list = fe('components', 'EnquiryList.tsx');
    assert.doesNotMatch(list, /useEffect\(\(\) => \{ setPage\(1\); \}/);
    assert.match(list, /const setAgentFilter = \(v: string\) => setView\(prev => \(\{ \.\.\.prev, agentFilter: v, page: 1 \}\)\)/);
    assert.match(list, /const setPage = \(p: number\) => setView\(prev => \(\{ \.\.\.prev, page: p \}\)\)/);
  });
});

describe('agent filter stays visible and scoped while searching', () => {
  it('the agent dropdown is no longer hidden by an active query', () => {
    const list = fe('components', 'EnquiryList.tsx');
    assert.match(list, /hideAgentFilter=\{redacted\}/);
    assert.doesNotMatch(list, /hideAgentFilter=\{redacted \|\| !!query\}/);
    assert.match(list, /setSourceFilter=\{redacted \? undefined : setSourceFilter\}/);
  });

  it('local and database search results both honour agent + source filters', () => {
    const list = fe('components', 'EnquiryList.tsx');
    assert.match(list, /agentFilter === "all" \|\| e\.assignedAgentId === agentFilter/);
    assert.match(list, /sourceFilter === "all" \|\| \(e\.source \|\| "TL"\) === sourceFilter/);
    assert.match(list, /db\.rows\.filter\(e => !seen\.has\(e\.id\) && matchesFilters\(e\)\)/);
    assert.match(list, /useEnquirySearch\(searchQuery, \{ agentId: agentFilter, source: sourceFilter \}\)/);
  });

  it('the search hook sends agentId + source to /api/enquiries', () => {
    const hook = fe('hooks', 'useEnquirySearch.ts');
    assert.match(hook, /params\.set\("agentId", agentId\)/);
    assert.match(hook, /params\.set\("source", source\)/);
    assert.match(hook, /\[q, agentId, source\]/);
  });

  it('the backend search applies the scope before the top-50 limit', () => {
    const route = be('src', 'worker', 'routes', 'enquiries.ts');
    assert.match(route, /c\.req\.query\('agentId'\)/);
    assert.match(route, /c\.req\.query\('source'\)/);
    const io = be('src', 'modules', 'enquiries', 'routes-parts', 'io.ts');
    assert.match(io, /store\.searchEnquiries\(fitted, 50, \{ agentId, source \}\)/);
    const d1 = be('src', 'modules', 'enquiries', 'store-parts', 'io.ts');
    assert.match(d1, /assignedAgentId = \?/);
    assert.match(d1, /COALESCE\(NULLIF\(source, ''\), 'TL'\) = \?/);
    const prisma = be('src', 'modules', 'enquiries', 'store-prisma.ts');
    assert.match(prisma, /where\.assignedAgentId = filters\.agentId/);
    assert.match(prisma, /filters\.source === "TL"/);
  });
});
