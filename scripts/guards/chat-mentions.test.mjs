// chat-mentions.test.mjs — Guard: @-mention ids stay member-only, ordered,
// capped, and self/root-free; edits only surface fresh tags.
//
// Run: node --test scripts/guards/chat-mentions.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile, BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const mentions = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'chat', 'mentions.ts'))).href);
const feMentions = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'components', 'chat', 'mentions.ts'), { alias: { '@': FRONTEND_SRC } })).href);

const MEMBERS = ['u1', 'u2', 'u3'];
const ROOTS = new Set(['root-1']);

describe('sanitizeMentionIds', () => {
  it('keeps member ids in order, de-duplicated', () => {
    assert.deepEqual(
      mentions.sanitizeMentionIds(['u2', 'u1', 'u2', 'u3'], { memberIds: MEMBERS, senderId: 'u9' }),
      ['u2', 'u1', 'u3'],
    );
  });

  it('drops non-members, the sender, and root ids', () => {
    assert.deepEqual(
      mentions.sanitizeMentionIds(['u1', 'stranger', 'u1-self', 'root-1'], {
        memberIds: MEMBERS, senderId: 'u1-self', rootIds: ROOTS,
      }),
      ['u1'],
    );
  });

  it('parses JSON-string columns and caps at MAX_MENTIONS', () => {
    const many = Array.from({ length: 30 }, (_, i) => `m${i}`);
    const out = mentions.sanitizeMentionIds(JSON.stringify(many), { memberIds: many, senderId: 'x' });
    assert.equal(out.length, mentions.MAX_MENTIONS);
    assert.deepEqual(mentions.parseMentionIds('not-json'), []);
    assert.deepEqual(mentions.parseMentionIds(null), []);
  });
});

describe('diffMentions', () => {
  it('returns only freshly added ids', () => {
    assert.deepEqual(mentions.diffMentions(['u1', 'u2'], ['u2', 'u3']), ['u3']);
    assert.deepEqual(mentions.diffMentions(['u1'], ['u1']), []);
  });
});

describe('composer @ detection (FE mirror)', () => {
  it('finds the token at the caret, at start or after space/paren', () => {
    assert.deepEqual(feMentions.findMentionQuery('hello @ra', 9), { query: 'ra', start: 6 });
    assert.deepEqual(feMentions.findMentionQuery('@ra', 3), { query: 'ra', start: 0 });
    assert.deepEqual(feMentions.findMentionQuery('(@ra', 4), { query: 'ra', start: 1 });
  });

  it('ignores emails and tokens followed by a space', () => {
    assert.equal(feMentions.findMentionQuery('mail foo@bar', 12), null);
    assert.equal(feMentions.findMentionQuery('hello @ra there', 10), null);
    assert.equal(feMentions.findMentionQuery('hello', 5), null);
  });

  it('inserts @Name plus trailing space and moves the caret', () => {
    assert.deepEqual(feMentions.insertMention('hi @ra', 6, 3, 'Rani'), { text: 'hi @Rani ', caret: 9 });
  });

  it('prunes ids whose @Name left the text, keeps unknown ids', () => {
    const names = new Map([['u1', 'Rani'], ['u2', 'Heena']]);
    assert.deepEqual(feMentions.pruneMentions('hi @Rani', ['u1', 'u2', 'u9'], names), ['u1', 'u9']);
  });

  it('filters candidates case-insensitively, capped', () => {
    const users = [{ id: 'u1', name: 'Rani' }, { id: 'u2', name: 'Heena' }];
    assert.deepEqual(feMentions.filterMentionCandidates(users, 'hee').map((u) => u.id), ['u2']);
    assert.equal(feMentions.filterMentionCandidates(users, '').length, 2);
  });
});
