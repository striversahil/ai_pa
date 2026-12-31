// modules/lms/store.ts — raw D1 persistence for LMS tables (non-core tables).
import type { LmsAnswerRow, LmsProgressRow } from './types';

type Db = any;

async function all<T = any>(db: Db, sql: string, binds: unknown[] = []): Promise<T[]> {
  const res = await db.prepare(sql).bind(...binds).all();
  return (res?.results ?? []) as T[];
}
async function one<T = any>(db: Db, sql: string, binds: unknown[] = []): Promise<T | null> {
  return (await db.prepare(sql).bind(...binds).first()) as T | null;
}

export async function getActiveVersion(db: Db): Promise<any | null> {
  return one(db, `SELECT * FROM "LmsVersion" WHERE status = 'active' ORDER BY activatedAt DESC, createdAt DESC LIMIT 1`);
}

export async function getVersion(db: Db, id: string): Promise<any | null> {
  return one(db, `SELECT * FROM "LmsVersion" WHERE id = ?`, [id]);
}

export async function listVersions(db: Db): Promise<any[]> {
  return all(db, `SELECT id, schemaVersion, title, description, status, sectionCount, moduleCount,
    chapterCount, cardCount, questionCount, importedBy, importedByName, createdAt, activatedAt
    FROM "LmsVersion" ORDER BY createdAt DESC LIMIT 20`);
}

export async function loadContent(db: Db, version: any) {
  const versionId = String(version.id);
  const [sections, modules, chapters, cards, questions] = await Promise.all([
    all(db, `SELECT * FROM "LmsSection" WHERE versionId = ? ORDER BY sortOrder, id`, [versionId]),
    all(db, `SELECT * FROM "LmsModule" WHERE versionId = ? ORDER BY sortOrder, id`, [versionId]),
    all(db, `SELECT * FROM "LmsChapter" WHERE versionId = ? ORDER BY sortOrder, id`, [versionId]),
    all(db, `SELECT * FROM "LmsCard" WHERE versionId = ? ORDER BY sortOrder, id`, [versionId]),
    all(db, `SELECT * FROM "LmsQuestion" WHERE versionId = ? ORDER BY sortOrder, id`, [versionId]),
  ]);
  return { version, sections, modules, chapters, cards, questions };
}

export async function listProgress(db: Db, userId: string): Promise<LmsProgressRow[]> {
  return all(db, `SELECT * FROM "LmsProgress" WHERE userId = ?`, [userId]);
}
export async function listAnswers(db: Db, userId: string): Promise<LmsAnswerRow[]> {
  return all(db, `SELECT * FROM "LmsAnswer" WHERE userId = ?`, [userId]);
}
export async function listAllProgress(db: Db): Promise<LmsProgressRow[]> {
  return all(db, `SELECT * FROM "LmsProgress"`);
}
export async function listAllAnswers(db: Db): Promise<LmsAnswerRow[]> {
  return all(db, `SELECT * FROM "LmsAnswer"`);
}

export async function getCardRow(db: Db, versionId: string, cardId: string): Promise<any | null> {
  return one(db, `SELECT * FROM "LmsCard" WHERE versionId = ? AND id = ?`, [versionId, cardId]);
}
export async function getChapterRow(db: Db, versionId: string, id: string): Promise<any | null> {
  return one(db, `SELECT * FROM "LmsChapter" WHERE versionId = ? AND id = ?`, [versionId, id]);
}
export async function getModuleRow(db: Db, versionId: string, id: string): Promise<any | null> {
  return one(db, `SELECT * FROM "LmsModule" WHERE versionId = ? AND id = ?`, [versionId, id]);
}
export async function getSectionRow(db: Db, versionId: string, id: string): Promise<any | null> {
  return one(db, `SELECT * FROM "LmsSection" WHERE versionId = ? AND id = ?`, [versionId, id]);
}
export async function getQuestionRow(db: Db, versionId: string, id: string): Promise<any | null> {
  return one(db, `SELECT * FROM "LmsQuestion" WHERE versionId = ? AND id = ?`, [versionId, id]);
}
export async function getProgressRow(db: Db, userId: string, cardId: string): Promise<LmsProgressRow | null> {
  return one(db, `SELECT * FROM "LmsProgress" WHERE userId = ? AND cardId = ?`, [userId, cardId]);
}
export async function getAnswerRow(db: Db, userId: string, questionId: string): Promise<LmsAnswerRow | null> {
  return one(db, `SELECT * FROM "LmsAnswer" WHERE userId = ? AND questionId = ?`, [userId, questionId]);
}

export async function upsertCardProgress(db: Db, userId: string, cardId: string, status: 'in_progress' | 'completed', now: string) {
  if (status === 'completed') {
    await db.prepare(
      `INSERT INTO "LmsProgress" (userId, cardId, status, startedAt, completedAt, lastViewedAt, updatedAt)
       VALUES (?, ?, 'completed', ?, ?, ?, ?)
       ON CONFLICT(userId, cardId) DO UPDATE SET
         status = 'completed',
         startedAt = CASE WHEN "LmsProgress".startedAt = '' THEN excluded.startedAt ELSE "LmsProgress".startedAt END,
         completedAt = CASE WHEN "LmsProgress".completedAt = '' THEN excluded.completedAt ELSE "LmsProgress".completedAt END,
         lastViewedAt = excluded.lastViewedAt,
         updatedAt = excluded.updatedAt`,
    ).bind(userId, cardId, now, now, now, now).run();
    return;
  }
  await db.prepare(
    `INSERT INTO "LmsProgress" (userId, cardId, status, startedAt, completedAt, lastViewedAt, updatedAt)
     VALUES (?, ?, 'in_progress', ?, '', ?, ?)
     ON CONFLICT(userId, cardId) DO UPDATE SET
       startedAt = CASE WHEN "LmsProgress".startedAt = '' THEN excluded.startedAt ELSE "LmsProgress".startedAt END,
       lastViewedAt = excluded.lastViewedAt,
       updatedAt = excluded.updatedAt`,
  ).bind(userId, cardId, now, now, now).run();
}

export async function upsertAnswer(
  db: Db, userId: string, questionId: string, answerJson: string,
  isCorrect: boolean, score: number, questionHash: string, now: string,
) {
  await db.prepare(
    `INSERT INTO "LmsAnswer" (userId, questionId, answerJson, isCorrect, score, attempts, bestScore, questionHash, answeredAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
     ON CONFLICT(userId, questionId) DO UPDATE SET
       answerJson = excluded.answerJson,
       isCorrect = excluded.isCorrect,
       score = excluded.score,
       attempts = "LmsAnswer".attempts + 1,
       bestScore = MAX("LmsAnswer".bestScore, excluded.bestScore),
       questionHash = excluded.questionHash,
       answeredAt = excluded.answeredAt,
       updatedAt = excluded.updatedAt`,
  ).bind(userId, questionId, answerJson, isCorrect ? 1 : 0, score, score, questionHash, now, now).run();
}

export async function activateVersionBatch(db: Db, versionId: string, now: string, logStmt?: any) {
  const stmts = [
    db.prepare(`UPDATE "LmsVersion" SET status = 'archived' WHERE status = 'active' AND id <> ?`).bind(versionId),
    db.prepare(`UPDATE "LmsVersion" SET status = 'active', activatedAt = ? WHERE id = ?`).bind(now, versionId),
  ];
  if (logStmt) stmts.push(logStmt);
  return db.batch(stmts);
}

export async function deleteStagedVersion(db: Db, versionId: string) {
  await db.batch([
    db.prepare(`DELETE FROM "LmsQuestion" WHERE versionId = ?`).bind(versionId),
    db.prepare(`DELETE FROM "LmsCard" WHERE versionId = ?`).bind(versionId),
    db.prepare(`DELETE FROM "LmsChapter" WHERE versionId = ?`).bind(versionId),
    db.prepare(`DELETE FROM "LmsModule" WHERE versionId = ?`).bind(versionId),
    db.prepare(`DELETE FROM "LmsSection" WHERE versionId = ?`).bind(versionId),
    db.prepare(`DELETE FROM "LmsVersion" WHERE id = ? AND status = 'staging'`).bind(versionId),
  ]);
}
