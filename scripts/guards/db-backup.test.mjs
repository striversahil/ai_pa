// db-backup.test.mjs — the daily D1 backup must stay on one fixed slot, keep
// its workflow dispatch-only, never delete from R2, stay memory-bounded, and
// keep the restore path replayable (D1's export orders a trigger before the
// view it references, so the ordered rebuild is what makes a restore possible).
//
// 2026-12-11: single D1 `waba-worker`; no verifiable backup existed. Backup =
// Worker cron 22:00 UTC (03:30 IST, after the 03:00 retention run) →
// db-backup.yml → scripts/db-backup-runner.js → R2 `founder-os-db-backups`.
// 2026-12-12: a whole-file replay froze a 5.9 GB WSL box (/tmp is tmpfs there),
// so every step now streams and the workdir falls back to disk.
//
// Run: `node --test "scripts/guards/*.test.mjs"` or `node scripts/guards/db-backup.test.mjs`
// Exit: 0 = invariant holds, 1 = regression.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { REPO_ROOT, BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const require = createRequire(import.meta.url);
const read = (...p) => readFileSync(join(...p), 'utf8');

const workflow = read(REPO_ROOT, '.github', 'workflows', 'db-backup.yml');
const cron = read(BACKEND_DIR, 'src', 'worker', 'cron.ts');
const runnerSrc = read(REPO_ROOT, 'scripts', 'db-backup-runner.js');
const retentionSrc = read(REPO_ROOT, 'scripts', 'db-backup-retention.js');
const restoreSrc = read(REPO_ROOT, 'scripts', 'db-restore-sql.js');
const settingsRoute = read(BACKEND_DIR, 'src', 'worker', 'routes', 'settings.ts');
const appSettings = read(BACKEND_DIR, 'src', 'shared', 'app-settings.ts');
const runnerRoute = read(BACKEND_DIR, 'src', 'worker', 'routes', 'runner.ts');
const settingsDashboard = read(FRONTEND_SRC, 'components', 'SettingsDashboard.tsx');
const architecture = read(REPO_ROOT, 'architecture.md');
const agents = read(REPO_ROOT, 'AGENTS.md');

const { dumpStats, reorderDump, workdirFor, hasSqlite3 } = require(join(REPO_ROOT, 'scripts', 'db-restore-sql.js'));
const { tierMaxAgeDays, lifecyclePolicy } = require(join(REPO_ROOT, 'scripts', 'db-backup-retention.js'));

describe('schedule', () => {
  it('fires at one fixed slot: 22:00 UTC (03:30 IST), after retention', () => {
    assert.match(cron, /export const DB_BACKUP_HHMM = 22 \* 60;/);
    assert.match(cron, /'db-backup': 'db-backup\.yml'/);
    assert.match(cron, /hhmm === DB_BACKUP_HHMM\) due\.push\('db-backup'\)/);
    // Retention runs at 21:30 UTC; the backup must come after it.
    assert.match(cron, /21 \* 60 \+ 30/);
  });

  it('is never skipped by a provider quiet-hours gate (D1-only job)', () => {
    // Zoho retired 2026-12-16: no external books provider is polled, so the
    // every-15min quiet-hours gate is gone and every due workflow fires.
    assert.doesNotMatch(cron, /isOpsWindow/);
    assert.doesNotMatch(cron, /every-15min/);
  });

  it('the workflow has no native schedule (Worker dispatch only)', () => {
    assert.doesNotMatch(workflow, /^\s*schedule:/m);
    assert.match(workflow, /^\s*workflow_dispatch:/m);
  });

  it('a backup is never cancelled mid-upload', () => {
    assert.match(workflow, /concurrency:\s*\n\s*group: db-backup\s*\n\s*cancel-in-progress: false/);
  });
});

describe('runner', () => {
  it('retries a locked export instead of failing the night', () => {
    assert.match(runnerSrc, /attempt <= 5/);
    assert.match(runnerSrc, /SQLITE_LOCKED/);
    assert.match(runnerSrc, /setTimeout\(r, 60_000\)/);
  });

  it('exports, verifies, then publishes to the private R2 bucket', () => {
    assert.match(runnerSrc, /'d1', 'export', DB_NAME, '--remote'/);
    assert.match(runnerSrc, /const BUCKET = 'founder-os-db-backups'/);
    assert.match(runnerSrc, /daily\/\$\{istDate\}\.sql\.gz/);
    assert.match(runnerSrc, /latest\.sql\.gz/);
    assert.match(runnerSrc, /monthly\/\$\{month\}-01\.sql\.gz/);
  });

  it('gates on real structure: dump tables EQUAL the live database', () => {
    assert.match(runnerSrc, /stats\.tables !== live/);
    assert.match(runnerSrc, /stats\.hasTrailer/);
    assert.match(runnerSrc, /stats\.inserts < MIN_INSERTS/);
  });

  it('replays the dump when sqlite3 exists and requires integrity_check = ok', () => {
    assert.match(runnerSrc, /replayVerify\(dumpPath, workdir\)/);
    assert.match(runnerSrc, /replay\.integrity !== 'ok'/);
    assert.match(runnerSrc, /replay\.tables !== stats\.tables/);
    assert.match(runnerSrc, /replayMode === 'auto' && canReplay/);
  });

  it('drills a real D1 import once a month, then removes the scratch DB', () => {
    assert.match(runnerSrc, /waba-worker-drill-\$\{Date\.now\(\)\}/);
    assert.match(runnerSrc, /'d1', 'create', scratch/);
    assert.match(runnerSrc, /'d1', 'delete', scratch, '-y'/);
    // D1 caps one statement at 100 KB: the drill imports a capped copy and
    // reports the rows it cannot re-insert instead of failing the whole run.
    assert.match(runnerSrc, /DRILL_MAX_SQL_BYTES = 95_000/);
    assert.match(runnerSrc, /maxSqlBytes: DRILL_MAX_SQL_BYTES/);
    assert.match(runnerSrc, /oversized: ordered\.oversized/);
  });

  it('never deletes R2 objects (retention is lifecycle-only)', () => {
    assert.doesNotMatch(runnerSrc, /r2', 'object', 'delete'/);
    assert.doesNotMatch(runnerSrc, /r2 object delete/);
  });

  it('writes the health row Settings reads', () => {
    assert.match(runnerSrc, /db:backup:latest/);
    assert.match(runnerSrc, /db:backup:\$\{istDate\}/);
  });

  it('streams: no whole-dump read and no gzipSync', () => {
    assert.doesNotMatch(runnerSrc, /readFileSync\(dumpPath\)/);
    assert.doesNotMatch(runnerSrc, /gzipSync/);
    assert.match(runnerSrc, /createReadStream\(dumpPath\)/);
    assert.match(runnerSrc, /createGzip\(\{ level: 9 \}\)/);
    assert.match(runnerSrc, /workdirFor\('db-backup-'\)/);
  });
});

describe('workdir', () => {
  it('never parks a 400 MB dump in a RAM-backed tmpfs', () => {
    assert.match(restoreSrc, /TMPFS_MAGIC = 0x01021994/);
    assert.match(restoreSrc, /statfsSync\(tmp\)\.type === TMPFS_MAGIC/);
    const wd = workdirFor('db-test-');
    try {
      const isTmpfs = (() => { try { return require('node:fs').statfsSync(tmpdir()).type === 0x01021994; } catch { return false; } })();
      if (isTmpfs) assert.ok(!wd.startsWith(tmpdir()), `workdir landed on tmpfs: ${wd}`);
    } finally {
      rmSync(wd, { recursive: true, force: true });
    }
  });
});

describe('restore path', () => {
  it('re-emits data before views, then triggers, then indexes', () => {
    const marker = "for (const kind of ['view', 'trigger', 'index'])";
    const body = restoreSrc.slice(restoreSrc.indexOf(marker), restoreSrc.indexOf('counts.total ='));
    assert.match(body, /view/);
    assert.ok(marker, 'specials are appended view → trigger → index');
    // And data is written while streaming, before the specials are appended.
    const writeIdx = restoreSrc.indexOf("await write(text + ';\\n')");
    assert.ok(writeIdx > 0 && writeIdx < restoreSrc.indexOf(marker));
  });

  it('reorders a dump whose INSERT value contains a newline and whose trigger has CASE … END;', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'db-reorder-'));
    try {
      const dump = join(dir, 'dump.sql');
      writeFileSync(dump, [
        'PRAGMA defer_foreign_keys=TRUE;',
        'CREATE TABLE core_customer (id TEXT PRIMARY KEY, note TEXT);',
        "INSERT INTO core_customer VALUES('a', 'x;y''z');",
        "INSERT INTO core_customer VALUES('b', 'line1\nline2; end');",
        'CREATE TRIGGER trg_MasterCustomer_insert INSTEAD OF INSERT ON MasterCustomer',
        'BEGIN',
        '  INSERT INTO core_customer (id, note) SELECT NEW.id, CASE',
        "    WHEN NEW.note IS NULL THEN 'fallback; note' ELSE NEW.note",
        '  END;',
        "  SELECT RAISE(ABORT, 'no; insert');",
        'END;',
        'CREATE VIEW MasterCustomer AS SELECT * FROM core_customer;',
        'CREATE INDEX ix_customer_note ON core_customer(note);',
      ].join('\n'));
      const s = dumpStats(dump);
      assert.equal(s.tables, 1);
      assert.equal(s.inserts, 2);
      assert.equal(s.hasTrailer, true);
      const ordered = join(dir, 'ordered.sql');
      const c = await reorderDump(dump, ordered);
      assert.deepEqual(
        { tables: c.tables, inserts: c.inserts, views: c.views, triggers: c.triggers, indexes: c.indexes },
        { tables: 1, inserts: 2, views: 1, triggers: 1, indexes: 1 },
      );
      const text = readFileSync(ordered, 'latin1');
      const ins = text.indexOf('INSERT INTO');
      const vi = text.indexOf('CREATE VIEW');
      const ti = text.indexOf('CREATE TRIGGER');
      const ii = text.indexOf('CREATE INDEX');
      assert.ok(ins >= 0 && ins < vi && vi < ti && ti < ii, `bad order ins=${ins} view=${vi} trigger=${ti} index=${ii}`);
      const trigger = text.slice(ti, ii);
      assert.match(trigger, /no; insert/); // inner `;` did not split the body
      assert.match(trigger, /END;\s*$/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('caps oversized rows when asked and reports them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'db-cap-'));
    try {
      const dump = join(dir, 'dump.sql');
      const big = 'x'.repeat(200);
      writeFileSync(dump, [
        'CREATE TABLE t (id INTEGER, v TEXT);',
        "INSERT INTO t VALUES(1, 'small');",
        `INSERT INTO t VALUES(2, '${big}');`,
      ].join('\n'));
      const out = join(dir, 'ordered.sql');
      const c = await reorderDump(dump, out, { maxSqlBytes: 150 });
      assert.equal(c.inserts, 1);
      assert.equal(c.oversized.rows, 1);
      assert.equal(c.oversized.tables.t, 1);
      const text = readFileSync(out, 'latin1');
      assert.match(text, /'small'/);
      assert.doesNotMatch(text, /x{200}/);
      assert.match(text, /^PRAGMA foreign_keys=OFF;/, 'a capped copy disables FK checks for skipped parents');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('stats a dump without loading it whole', () => {
    assert.match(restoreSrc, /readSync\(fd, buf, 0, CHUNK/);
    assert.doesNotMatch(restoreSrc, /readFileSync\(dumpPath\)/);
  });

  it('the replay helper needs the sqlite3 CLI and never uses python executescript', () => {
    assert.match(restoreSrc, /hasSqlite3/);
    assert.doesNotMatch(restoreSrc, /executescript\s*\(/);
    assert.equal(typeof hasSqlite3(), 'boolean');
  });
});

describe('retention (GFS)', () => {
  it('promotes weekly/monthly/yearly copies on their own cadence', () => {
    assert.match(runnerSrc, /weekly\/\$\{istDate\}\.sql\.gz/);
    assert.match(runnerSrc, /monthly\/\$\{month\}-01\.sql\.gz/);
    assert.match(runnerSrc, /yearly\/\$\{year\}\.sql\.gz/);
    // A disabled tier (0) writes no copy.
    assert.match(runnerSrc, /retention\.weeklyWeeks > 0/);
    assert.match(runnerSrc, /retention\.yearlyYears > 0/);
  });

  it('applies the ladder as an R2 lifecycle policy, never per-object deletes', () => {
    assert.match(runnerSrc, /'r2', 'bucket', 'lifecycle', 'set'/);
    assert.match(runnerSrc, /lifecyclePolicy\(retention\)/);
    assert.match(retentionSrc, /deleteObjectsTransition/);
    assert.match(retentionSrc, /abortMultipartUploadsTransition/);
    // Neither file may issue an object delete — retention is lifecycle-only.
    assert.doesNotMatch(runnerSrc, /r2', 'object', 'delete'/);
    assert.doesNotMatch(retentionSrc, /'object', 'delete'/);
  });

  it('pins monthly/yearly to the calendar, not 30/365 days', () => {
    // 2026-12-14 IST: keep 12 months = Jan..Dec 2026 → cutoff 2026-01-01.
    // daysBetween(2026-01-01, 2026-12-14) = 347, +1 day grace = 348.
    assert.equal(tierMaxAgeDays('monthly', 12, new Date('2026-12-14T00:00:00Z')), 348);
    // Keep 5 years = 2022..2026 → cutoff 2022-01-01.
    // 2022-01-01..2026-12-14 = 1808 days (2024 is a leap year), +1 = 1809.
    assert.equal(tierMaxAgeDays('yearly', 5, new Date('2026-12-14T00:00:00Z')), 1809);
    // Rolling into the next month drops exactly one monthly.
    assert.equal(tierMaxAgeDays('monthly', 12, new Date('2027-01-01T00:00:00Z')), 335);
    // Daily/weekly are fixed-length; 0 = tier off (drain in a day).
    assert.equal(tierMaxAgeDays('daily', 14, new Date()), 14);
    assert.equal(tierMaxAgeDays('weekly', 8, new Date()), 56);
    assert.equal(tierMaxAgeDays('monthly', 0, new Date()), 1);
  });

  it('always emits the multipart-abort rule (lifecycle set replaces the policy)', () => {
    const rules = lifecyclePolicy({ dailyDays: 14, weeklyWeeks: 8, monthlyMonths: 12, yearlyYears: 5 }).rules;
    assert.ok(rules.some((r) => r.id === 'abort-multipart' && r.abortMultipartUploadsTransition));
    assert.equal(rules.filter((r) => r.deleteObjectsTransition).length, 4);
  });

  it('reads the configurable Setting through the secret runner endpoint', () => {
    assert.match(runnerSrc, /\/api\/runner\/backup-config/);
    assert.match(runnerSrc, /loadRetention/);
    assert.match(appSettings, /'db:backup:retention'/);
    assert.match(appSettings, /dailyDays: 14/);
    assert.match(runnerRoute, /\/api\/runner\/backup-config/);
  });

  it('never blocks a backup when the retention config is unavailable', () => {
    assert.match(runnerSrc, /using defaults/);
  });
});

describe('surfaces', () => {
  it('GET /api/settings surfaces the last run as preview.backup', () => {
    assert.match(settingsRoute, /getAppSetting\('db:backup:latest'\)/);
    assert.match(settingsRoute, /backup,/);
  });

  it('the Settings dashboard renders the backup card', () => {
    assert.match(settingsDashboard, /Database backup/);
    assert.match(settingsDashboard, /preview\?\.backup/);
  });

  it('docs move with the code', () => {
    assert.match(architecture, /§?6\.5 Database backup & restore/);
    assert.match(architecture, /22:00 UTC/);
    assert.match(agents, /CLOUDFLARE_ACCOUNT_ID/);
  });
});
