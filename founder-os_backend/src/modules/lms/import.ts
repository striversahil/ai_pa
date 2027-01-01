// modules/lms/import.ts — stage, diff, publish and roll back LMS JSON courses.
import { withLmsImportAudit } from './audit';
import { cardHash, hashText, questionHash, stableStringify } from './validate';
import type { LmsCourseInput } from './types';
import {
  deleteStagedVersion, getActiveVersion, getVersion, loadContent,
} from './store';

type Db = any;

function answerKeyJson(q: import('./types').LmsQuestionInput) {
  const key: Record<string, unknown> = {
    correctOptionIds: q.correctOptionIds,
    acceptedAnswers: q.acceptedAnswers,
  };
  if (q.type === 'numeric') {
    key.correctValue = q.correctValue;
    key.tolerance = q.tolerance;
    key.unit = q.unit;
  }
  return JSON.stringify(key);
}

function versionCounts(course: LmsCourseInput) {
  let chapters = 0, cards = 0, questions = 0, modules = 0;
  for (const s of course.sections) for (const m of s.modules) {
    modules += 1; questions += m.quiz.length;
    for (const c of m.chapters) {
      chapters += 1;
      for (const k of c.cards) { cards += 1; questions += k.questions.length; }
    }
  }
  return { sections: course.sections.length, modules, chapters, cards, questions };
}

export async function stageCourse(db: Db, course: LmsCourseInput, actor: { userId: string; name: string }, now: string) {
  const id = crypto.randomUUID();
  const counts = versionCounts(course);
  const checksum = hashText(stableStringify(course));
  const statements: any[] = [];
  statements.push(db.prepare(
    `INSERT INTO "LmsVersion" (id, schemaVersion, title, description, checksum, status,
      sectionCount, moduleCount, chapterCount, cardCount, questionCount,
      importedBy, importedByName, createdAt, activatedAt)
     VALUES (?, ?, ?, ?, ?, 'staging', ?, ?, ?, ?, ?, ?, ?, ?, '')`,
  ).bind(
    id, course.schemaVersion, course.title, course.description, checksum,
    counts.sections, counts.modules, counts.chapters, counts.cards, counts.questions,
    actor.userId, actor.name, now,
  ));
  const prose = (accent: string) => accent || '';
  course.sections.forEach((sec, si) => {
    statements.push(db.prepare(
      `INSERT INTO "LmsSection" (versionId, id, title, description, accent, estimatedMinutes, sortOrder)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, sec.id, sec.title, sec.description, sec.accent, sec.estimatedMinutes, si));
    sec.modules.forEach((mod, mi) => {
      statements.push(db.prepare(
        `INSERT INTO "LmsModule" (versionId, id, sectionId, title, description, accent,
          estimatedMinutes, quizRequiredForCompletion, sortOrder)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, mod.id, sec.id, mod.title, mod.description, prose(mod.accent),
        mod.estimatedMinutes, mod.quizRequiredForCompletion ? 1 : 0, mi));
      mod.quiz.forEach((q, qi) => {
        statements.push(db.prepare(
          `INSERT INTO "LmsQuestion" (versionId, id, scope, scopeId, type, prompt, optionsJson,
            answerKeyJson, explanation, requiredForCompletion, points, sortOrder, contentHash)
           VALUES (?, ?, 'module', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(id, q.id, mod.id, q.type, q.prompt, JSON.stringify(q.options),
          answerKeyJson(q), q.explanation, q.requiredForCompletion ? 1 : 0, q.points, qi, questionHash(q)));
      });
      mod.chapters.forEach((ch, ci) => {
        statements.push(db.prepare(
          `INSERT INTO "LmsChapter" (versionId, id, moduleId, title, description, sortOrder)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).bind(id, ch.id, mod.id, ch.title, ch.description, ci));
        ch.cards.forEach((card, ki) => {
          statements.push(db.prepare(
            `INSERT INTO "LmsCard" (versionId, id, chapterId, title, eyebrow, description,
              conversationJson, output, resourcesJson, expectedCapture, ruleNote, estimatedMinutes, sortOrder, contentHash)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(id, card.id, ch.id, card.title, card.eyebrow, card.description,
            JSON.stringify(card.conversation), card.output, JSON.stringify(card.resources),
            card.expectedCapture || '', card.rule || '', card.estimatedMinutes, ki, cardHash(card)));
          card.questions.forEach((q, qi) => {
            statements.push(db.prepare(
              `INSERT INTO "LmsQuestion" (versionId, id, scope, scopeId, type, prompt, optionsJson,
                answerKeyJson, explanation, requiredForCompletion, points, sortOrder, contentHash)
               VALUES (?, ?, 'card', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            ).bind(id, q.id, card.id, q.type, q.prompt, JSON.stringify(q.options),
              answerKeyJson(q), q.explanation, q.requiredForCompletion ? 1 : 0, q.points, qi, questionHash(q)));
          });
        });
      });
    });
  });

  try {
    for (let i = 0; i < statements.length; i += 60) {
      await db.batch(statements.slice(i, i + 60));
    }
  } catch (e) {
    await deleteStagedVersion(db, id).catch(() => {});
    throw e;
  }
  return { id, checksum, counts, statements: statements.length };
}

function normalizedRows(content: any): {
  sections: Map<string, string>; modules: Map<string, string>; chapters: Map<string, string>;
  cards: Map<string, string>; questions: Map<string, string>;
} {
  return {
    sections: new Map<string, string>(content.sections.map((x: any) => [String(x.id), stableStringify({
      title: x.title, description: x.description, accent: x.accent, estimatedMinutes: x.estimatedMinutes,
    })])),
    modules: new Map<string, string>(content.modules.map((x: any) => [String(x.id), stableStringify({
      sectionId: x.sectionId, title: x.title, description: x.description, accent: x.accent,
      estimatedMinutes: x.estimatedMinutes, quizRequiredForCompletion: x.quizRequiredForCompletion,
    })])),
    chapters: new Map<string, string>(content.chapters.map((x: any) => [String(x.id), stableStringify({
      moduleId: x.moduleId, title: x.title, description: x.description,
    })])),
    cards: new Map<string, string>(content.cards.map((x: any) => [String(x.id), String(x.contentHash ?? '')])),
    questions: new Map<string, string>(content.questions.map((x: any) => [String(x.id), String(x.contentHash ?? '')])),
  };
}

function diffMap(prev: Map<string, string>, next: Map<string, string>) {
  let added = 0, updated = 0, unchanged = 0, removed = 0;
  for (const [id, hash] of next) {
    if (!prev.has(id)) added += 1;
    else if (prev.get(id) === hash) unchanged += 1;
    else updated += 1;
  }
  for (const id of prev.keys()) if (!next.has(id)) removed += 1;
  return { added, updated, unchanged, removed };
}

export async function diffAgainstActive(db: Db, course: LmsCourseInput) {
  const active = await getActiveVersion(db);
  const next = normalizedRows({
    sections: course.sections,
    modules: course.sections.flatMap((s) => s.modules.map((m) => ({ ...m, sectionId: s.id }))),
    chapters: course.sections.flatMap((s) => s.modules.flatMap((m) => m.chapters.map((c) => ({ ...c, moduleId: m.id })))),
    cards: course.sections.flatMap((s) => s.modules.flatMap((m) => m.chapters.flatMap((c) => c.cards.map((k) => ({
      id: k.id, contentHash: cardHash(k),
    }))))),
    questions: course.sections.flatMap((s) => s.modules.flatMap((m) => [
      ...m.quiz.map((q) => ({ id: q.id, contentHash: questionHash(q) })),
      ...m.chapters.flatMap((c) => c.cards.flatMap((k) => k.questions.map((q) => ({ id: q.id, contentHash: questionHash(q) })))),
    ])),
  });
  if (!active) {
    return {
      previousVersion: null,
      sections: diffMap(new Map(), next.sections), modules: diffMap(new Map(), next.modules),
      chapters: diffMap(new Map(), next.chapters), cards: diffMap(new Map(), next.cards),
      questions: diffMap(new Map(), next.questions),
    };
  }
  const prev = normalizedRows(await loadContent(db, active));
  return {
    previousVersion: { id: active.id, title: active.title, activatedAt: active.activatedAt },
    sections: diffMap(prev.sections, next.sections), modules: diffMap(prev.modules, next.modules),
    chapters: diffMap(prev.chapters, next.chapters), cards: diffMap(prev.cards, next.cards),
    questions: diffMap(prev.questions, next.questions),
  };
}

export async function publishCourse(db: Db, course: LmsCourseInput, actor: { userId: string; name: string }, meta?: { action?: string; extra?: Record<string, unknown> }) {
  const now = new Date().toISOString();
  const staged = await stageCourse(db, course, actor, now);
  try {
    const statements = [
      db.prepare(`UPDATE "LmsVersion" SET status = 'archived' WHERE status = 'active' AND id <> ?`).bind(staged.id),
      db.prepare(`UPDATE "LmsVersion" SET status = 'active', activatedAt = ? WHERE id = ? AND status = 'staging'`).bind(now, staged.id),
    ];
    await db.batch(withLmsImportAudit(db, statements, actor, staged.id, meta?.action ?? 'publish', { title: course.title, checksum: staged.checksum, counts: staged.counts, ...(meta?.extra ?? {}) }));
    return { id: staged.id, checksum: staged.checksum, counts: staged.counts, activatedAt: now };
  } catch (e) {
    await deleteStagedVersion(db, staged.id).catch(() => {});
    throw e;
  }
}

export async function rollbackVersion(db: Db, versionId: string, actor: { userId: string; name: string }) {
  const target = await getVersion(db, versionId);
  if (!target) throw Object.assign(new Error('LMS version not found'), { status: 404 });
  if (target.status === 'staging') throw Object.assign(new Error('Staged version cannot be activated until published'), { status: 400 });
  if (target.status === 'active') return { id: target.id, title: target.title, activatedAt: target.activatedAt, unchanged: true };
  const now = new Date().toISOString();
  const statements = [
    db.prepare(`UPDATE "LmsVersion" SET status = 'archived' WHERE status = 'active' AND id <> ?`).bind(versionId),
    db.prepare(`UPDATE "LmsVersion" SET status = 'active', activatedAt = ? WHERE id = ?`).bind(now, versionId),
  ];
  await db.batch(withLmsImportAudit(db, statements, actor, versionId, 'rollback', { title: target.title }));
  return { id: versionId, title: target.title, activatedAt: now, unchanged: false };
}

export function inspectCourse(course: LmsCourseInput) {
  return {
    counts: versionCounts(course),
    preview: {
      title: course.title,
      description: course.description,
      sections: course.sections.map((sec) => ({
        id: sec.id, title: sec.title, accent: sec.accent,
        modules: sec.modules.map((mod) => ({
          id: mod.id, title: mod.title, chapters: mod.chapters.length,
          cards: mod.chapters.reduce((n, c) => n + c.cards.length, 0),
          questions: mod.quiz.length + mod.chapters.reduce((n, c) => n + c.cards.reduce((m, k) => m + k.questions.length, 0), 0),
        })),
      })),
    },
  };
}
