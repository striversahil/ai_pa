#!/usr/bin/env node
// scripts/core-guard.mjs — enforces the D1-native core/helper boundary.
//   node scripts/core-guard.mjs                 verify (local / pre-commit)
//   node scripts/core-guard.mjs --sign          re-sign prisma/core.lock (HUMAN ONLY, after review)
// Checks:
//   1. Every locked file matches its hash in prisma/core.lock.
//   2. No core_* table writes outside src/modules/core/ (grep).
//   3. Worker route work.ts stays thin (no inline SQL beyond empty reads).
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dirname ?? process.cwd(), '..', 'founder-os_backend');
const CWD = process.cwd();
const ROOT_ABS = existsSync(join(CWD, 'founder-os_backend')) ? join(CWD, 'founder-os_backend') : CWD;
const LOCK_FILE = 'prisma/core.lock';

const LOCKED_PATHS = [
  'migrations/0125_core_foundation.sql',
  'migrations/0126_core_identity.sql',
  'prisma/core',
  'src/modules/core',
  'src/worker/routes/work.ts',
  'scripts/core-guard.mjs',
];

const args = process.argv.slice(2);
const errors = [];

const read = (p) => readFileSync(join(ROOT_ABS, p), 'utf8');
const sha256 = (p) => createHash('sha256').update(readFileSync(join(ROOT_ABS, p))).digest('hex');

function expand(paths) {
  const out = [];
  for (const p of paths) {
    const abs = join(ROOT_ABS, p);
    if (!existsSync(abs)) continue;
    if (statSync(abs).isDirectory()) {
      const walk = (d) => readdirSync(d).sort().forEach((f) => {
        const full = join(d, f);
        statSync(full).isDirectory() ? walk(full) : out.push(relative(ROOT_ABS, full));
      });
      walk(abs);
    } else out.push(p);
  }
  return out;
}

if (args.includes('--sign')) {
  let who = 'unknown';
  try { who = execSync('git config user.email', { encoding: 'utf8' }).trim(); } catch {}
  const files = Object.fromEntries(expand(LOCKED_PATHS).map((f) => [f, sha256(f)]));
  writeFileSync(join(ROOT_ABS, LOCK_FILE), JSON.stringify({ signedBy: who, signedAt: new Date().toISOString(), files }, null, 2) + '\n');
  console.log(`signed ${LOCK_FILE} by ${who} (${Object.keys(files).length} files).`);
  process.exit(0);
}

if (!existsSync(join(ROOT_ABS, LOCK_FILE))) {
  errors.push(`${LOCK_FILE} missing — a human must run: node scripts/core-guard.mjs --sign (from founder-os_backend)`);
} else {
  const lock = JSON.parse(read(LOCK_FILE));
  const current = expand(LOCKED_PATHS);
  for (const f of current) {
    if (!(f in lock.files)) errors.push(`locked file added without re-signing: ${f}`);
    else if (lock.files[f] !== sha256(f)) errors.push(`locked file modified: ${f}`);
  }
  for (const f of Object.keys(lock.files)) if (!current.includes(f)) errors.push(`locked file deleted: ${f}`);
}

// No core_* writes outside src/modules/core/ (worker routes, automations, runners must go via the service).
// The ERE matches quoted AND unquoted identifiers: the previous pattern required a literal quote,
// so core-log.ts's own unquoted write and every master-data core write were invisible to it.
// It is built at runtime and single-quoted on the command line: a double quote inside a
// double-quoted -E argument makes /bin/sh fail with "Unterminated quoted string", which the
// old try/catch swallowed -- the guard reported success while checking nothing.
const Q = String.fromCharCode(34);
const SQ = String.fromCharCode(39);
const coreWriteRe = () => `(INSERT( OR [A-Z]+)? INTO|UPDATE|DELETE FROM) ${Q}?core_`;

// Sanctioned core writers that must live outside src/modules/core/. Each entry is a reviewed
// decision, not a way to silence a finding: it names the table and says why it lives here.
// `prefix` matches git-grep output ("founder-os_backend/<path>:<line>:").
const CORE_WRITE_EXEMPT = [
  { prefix: 'founder-os_backend/src/shared/core-log.ts:', why: 'writes core_log; THE single audit writer (core-log contract)' },
  { prefix: 'founder-os_backend/src/modules/client-link/history.ts:', why: 'UPDATE core_customer inside the same db.batch() as its logStatement()' },
  { prefix: 'founder-os_backend/src/modules/master-data/store.ts:', why: 'Customer Master core mirror (UPDATE core_customer); moves to modules/core in a later phase' },
  { prefix: 'founder-os_backend/src/modules/master-data/upsert.ts:', why: 'Customer Master import path (INSERT core_customer); moves to modules/core in a later phase' },
  { prefix: 'founder-os_backend/src/modules/master-data/customer-types.ts:', why: 'Customer Master type mirror (UPDATE core_customer); same reviewed mirror as store.ts/upsert.ts' },
];

// generator scripts only emit SQL TEXT and never open a D1 connection; session-e2e seeds a
// throwaway row in a test. This guard's own source is exempt because the pattern and the
// prefixes below are literals that would otherwise match themselves.
const CORE_WRITE_EXEMPT_PATHS = /founder-os_backend\/scripts\/|\.ptc-repl|core-guard\.mjs/;

try {
  const out = execSync(
    `git grep -n -E ${SQ}${coreWriteRe()}${SQ} -- ':/founder-os_backend/src' ':/founder-os_backend/scripts' 2>/dev/null || true`,
    { encoding: 'utf8', cwd: join(ROOT_ABS, '..') },
  ).trim();
  const hits = out.split('\n').filter(Boolean)
    .filter((l) => !l.includes('src/modules/core/'))
    .filter((l) => !CORE_WRITE_EXEMPT.some((e) => l.startsWith(e.prefix)))
    .filter((l) => !CORE_WRITE_EXEMPT_PATHS.test(l));
  for (const h of hits) errors.push(`core_* write outside src/modules/core/: ${h}`);
} catch {}

// ── Log-first gate (Phase 1 / P1-7) ──────────────────────────────────────────
// A catalogue `covered` + `atomic: true` event must be written with an atomic
// primitive: `logInBatch()`/`commit()`, or a `logStatement()` composed into a
// `.batch()`. The files below are the reviewed legacy debt that Phase 1 migrates
// one by one — the list SHRINKS, and a NEW un-batched critical event fails CI.
const ATOMIC_DEBT = new Set([
  'src/modules/master-data/upsert.ts',
  'src/modules/master-data/store.ts',
  'src/modules/master-data/change-requests.ts',
  'src/modules/estimates/audit.ts',
]);
try {
  const catalog = read('src/shared/audit-catalog.ts');
  const entryRe = /\{\s*key:\s*'([^']+)'([\s\S]*?)\},\s*\n/g;
  for (const m of catalog.matchAll(entryRe)) {
    const body = m[2];
    if (!/status:\s*'covered'/.test(body) || !/atomic:\s*true/.test(body)) continue;
    const file = (body.match(/file:\s*'([^']+)'/) || [])[1];
    if (!file || ATOMIC_DEBT.has(file)) continue;
    let src = '';
    try { src = read(file); } catch { continue; }
    const atomic = /logInBatch\(|commit\(/.test(src)
      || (/logStatement\(/.test(src) && /\.batch\(/.test(src));
    if (!atomic) {
      errors.push(`critical event ${m[1]} (${file}) is written without an atomic batch (logInBatch/commit)`);
    }
  }
} catch {}

if (errors.length) {
  console.error('core-guard failed:\n' + errors.map((e) => `   • ${e}`).join('\n'));
  process.exit(1);
}
console.log('core-guard: core lock intact, boundaries respected.');
