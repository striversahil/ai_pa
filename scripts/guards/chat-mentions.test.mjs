// chat-mentions.test.mjs — Guard: @-mention ids stay member-only, ordered,
// capped, and self/root-free; edits only surface fresh tags.
//
// Run: node --test scripts/guards/chat-mentions.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile, BACKEND_DIR } from './_bundle.mjs';

const mentions = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'chat', 'mentions.ts'))).href);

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
