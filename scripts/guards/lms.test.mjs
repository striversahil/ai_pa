// lms.test.mjs — Guard Sales Academy (LMS): schema, grading, versioned import,
// learner progress, answer redaction and leaderboard.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';
import { sqliteD1 } from './_sqlite-d1.mjs';

const be = (...p) => readFileSync(join(BACKEND_DIR, ...p), 'utf8');
const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const BE = join(BACKEND_DIR, 'src', 'modules', 'lms');

const validate = await import(pathToFileURL(bundleToFile(join(BE, 'validate.ts'))).href);
const grading = await import(pathToFileURL(bundleToFile(join(BE, 'grading.ts'))).href);
const importer = await import(pathToFileURL(bundleToFile(join(BE, 'import.ts'))).href);
const service = await import(pathToFileURL(bundleToFile(join(BE, 'service.ts'))).href);
const modulesMod = await import(pathToFileURL(bundleToFile(join(BE, 'modules.ts'))).href);

const COURSE = {
  schemaVersion: 1,
  title: 'Test Academy',
  description: 'Guard fixture',
  sections: [{
    id: 'sec-1', title: 'Foundations', accent: 'indigo',
    modules: [{
      id: 'mod-1', title: 'Basics',
      quiz: {
        requiredForCompletion: false,
        questions: [{
          id: 'q-mod-1', type: 'single_choice', prompt: 'Module question?',
          options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
          correctOptionIds: ['a'], explanation: 'Module explanation',
        }],
      },
      chapters: [{
        id: 'ch-1', title: 'Start',
        cards: [{
          id: 'card-1', title: 'First card', description: 'Hello **world**',
          conversation: [{ role: 'customer', name: 'Buyer', text: 'Question?' }],
          output: 'Takeaway',
          questions: [{
            id: 'q-card-1', type: 'single_choice', prompt: 'Card question?',
            options: [{ id: 'a', label: 'Right' }, { id: 'b', label: 'Wrong' }],
            correctOptionIds: ['a'], explanation: 'Because A', requiredForCompletion: true,
          }],
        }],
      }],
    }],
  }],
};

describe('lms schema + grading pure', () => {
  it('validates the course shape and rejects duplicate IDs, bad URLs and bad option keys', () => {
    const ok = validate.validateCourse(COURSE);
    assert.equal(ok.ok, true);
    const dup = structuredClone(COURSE);
    dup.sections[0].modules[0].chapters[0].cards[0].id = 'ch-1';
    const r1 = validate.validateCourse(dup);
    assert.equal(r1.ok, false);
    assert.ok(r1.errors.some((e) => /duplicate id/.test(e.message)));
    const badUrl = structuredClone(COURSE);
    badUrl.sections[0].modules[0].chapters[0].cards[0].resources = [{ label: 'x', url: 'javascript:alert(1)' }];
    assert.equal(validate.validateCourse(badUrl).ok, false);
    const badOpt = structuredClone(COURSE);
    badOpt.sections[0].modules[0].chapters[0].cards[0].questions[0].correctOptionIds = ['nope'];
    assert.equal(validate.validateCourse(badOpt).ok, false);
  });

  it('grades choice, multi-choice and text; ungraded questions still accept an answer', () => {
    const key = JSON.stringify({ correctOptionIds: ['a'], acceptedAnswers: [] });
    assert.equal(grading.gradeQuestion({ type: 'single_choice', points: 2, answerKeyJson: key }, 'a').score, 2);
    assert.equal(grading.gradeQuestion({ type: 'single_choice', points: 2, answerKeyJson: key }, 'b').isCorrect, false);
    const multi = JSON.stringify({ correctOptionIds: ['a', 'b'] });
    assert.equal(grading.gradeQuestion({ type: 'multi_choice', points: 1, answerKeyJson: multi }, ['b', 'a']).isCorrect, true);
    const text = JSON.stringify({ acceptedAnswers: ['Acknowledge the concern'] });
    assert.equal(grading.gradeQuestion({ type: 'short_text', points: 1, answerKeyJson: text }, ' acknowledge the concern ').isCorrect, true);
    const open = grading.gradeQuestion({ type: 'long_text', points: 1, answerKeyJson: '{}' }, 'my reflection');
    assert.equal(open.graded, false);
    assert.equal(open.isCorrect, true);
    const numKey = JSON.stringify({ correctValue: 12, tolerance: 0.5, unit: 't/h' });
    assert.equal(grading.gradeQuestion({ type: 'numeric', points: 2, answerKeyJson: numKey }, '12.4').isCorrect, true);
    assert.equal(grading.gradeQuestion({ type: 'numeric', points: 2, answerKeyJson: numKey }, '13').isCorrect, false);
    assert.equal(grading.isQuestionGradable(numKey), true);
  });

  it('validates v2 multi-module courses, numeric questions, strict keys and V2 handoff envelopes', () => {
    const v2 = {
      schemaVersion: 2,
      title: 'V2 Academy',
      sections: [{
        id: 'sec-v2', title: 'Section', modules: [{
          id: 'mod-a', title: 'Module A',
          quiz: { requiredForCompletion: true, questions: [{
            id: 'q-num', type: 'numeric', prompt: 'How many?', correctValue: 12, tolerance: 0.5, unit: 't/h',
            explanation: 'Twelve.', points: 2,
          }] },
          chapters: [{ id: 'ch-a', title: 'Chapter A', cards: [{
            id: 'card-a', title: 'Card A', description: 'Read this',
            expectedCapture: 'Target output', rule: 'Do not guess',
            questions: [{ id: 'q-a', type: 'single_choice', prompt: 'Pick', options: ['Yes', 'No'], correctOptionIds: ['Yes'] }],
          }] }],
        }, {
          id: 'mod-b', title: 'Module B',
          chapters: [{ id: 'ch-b', title: 'Chapter B', cards: [{ id: 'card-b', title: 'Card B', output: 'Done' }] }],
        }],
      }],
    };
    const checked = validate.validateCourse(v2);
    assert.equal(checked.ok, true);
    assert.equal(checked.course.schemaVersion, 2);
    assert.equal(checked.course.sections[0].modules.length, 2);
    assert.equal(checked.course.sections[0].modules[0].chapters[0].cards[0].expectedCapture, 'Target output');
    assert.equal(checked.course.sections[0].modules[0].chapters[0].cards[0].rule, 'Do not guess');
    assert.equal(checked.course.sections[0].modules[0].quiz[0].correctValue, 12);
    assert.equal(checked.course.sections[0].modules[0].quiz[0].tolerance, 0.5);

    const typo = structuredClone(v2);
    typo.sections[0].modules[0].chapters[0].cards[0].descripton = 'typo';
    const bad = validate.validateCourse(typo);
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.some((e) => /unknown field "descripton"/.test(e.message)));

    const handoff = {
      schemaVersion: 2, packageType: 'bui_sales_academy_crm_module', moduleId: 'm1',
      crm: { entities: [] },
      lms: {
        schemaVersion: 1, title: 'Handoff Module', description: 'From v2 package',
        assets: [], completionPolicy: {}, deskChecklist: [],
        sections: [{
          id: 'sec-h', title: 'Handoff', description: 'Desc', accent: 'indigo', estimatedMinutes: 5,
          modules: [{
            id: 'mod-h', title: 'Handoff module', description: 'Desc', accent: 'indigo', estimatedMinutes: 5,
            practice: [], assetIds: [], originalUnitId: 'u1',
            quiz: { requiredForCompletion: false, questions: [] },
            chapters: [{ id: 'ch-h', title: 'Ch', cards: [{
              id: 'card-h', title: 'Handoff card', eyebrow: 'Core', description: 'Body',
              conversation: [{ role: 'trainer', name: 'Trainer', text: 'Watch this.' }],
              output: 'Takeaway', expectedCapture: 'Capture', rule: 'Rule',
              sourceMarkdown: 'raw', source: { sourceId: 's', locator: 'l' }, scriptVersion: 'v1',
              estimatedMinutes: null, resources: [{ kind: 'audio', label: 'Clip', url: null, assetId: 'a1', description: 'Audio' }],
              questions: [],
            }] }],
          }],
        }],
      },
    };
    const h = validate.validateCourse(handoff);
    assert.equal(h.ok, true);
    assert.equal(h.course.title, 'Handoff Module');
    assert.equal(h.course.sections[0].modules[0].chapters[0].cards[0].resources.length, 0, 'asset-only resources are skipped');
    assert.equal(h.course.sections[0].modules[0].chapters[0].cards[0].expectedCapture, 'Capture');

    const batch = validate.validateModulesInput([{ id: 'm-x', title: 'X', chapters: [{ id: 'c-x', title: 'C', cards: [{ id: 'k-x', title: 'K', description: 'D' }] }] }, { id: 'm-y', title: 'Y', chapters: [{ id: 'c-y', title: 'C', cards: [{ id: 'k-y', title: 'K', description: 'D' }] }] }]);
    assert.equal(batch.ok, true);
    assert.equal(batch.modules.length, 2);

    const v1q = validate.validateCourse(COURSE).course.sections[0].modules[0].quiz[0];
    assert.equal(validate.questionHash(v1q), validate.questionHash({ ...v1q, tolerance: 99, unit: 'x' }), 'non-numeric hash ignores unused numeric fields');
  });
});

describe('lms import + learner flow (real SQLite)', () => {
  it('publishes, redacts answers, enforces required questions, preserves progress and ranks learners', async () => {
    const { sql, db } = sqliteD1([
      'LmsVersion', 'LmsSection', 'LmsModule', 'LmsChapter', 'LmsCard', 'LmsQuestion',
      'LmsProgress', 'LmsAnswer', 'core_log', 'auth_scope', 'auth_user', 'auth_user_scope',
      'auth_role', 'auth_user_role', 'auth_role_scope',
    ]);
    sql.prepare(`INSERT INTO auth_scope (key, label) VALUES ('telecalling','Telecalling')`).run();
    sql.prepare(`INSERT INTO auth_user (id, email, name, isRoot, createdAt) VALUES ('u1','u1@test.local','Asha',0,'2026-01-01')`).run();
    sql.prepare(`INSERT INTO auth_user_scope (userId, scopeKey) VALUES ('u1','telecalling')`).run();
    const actor = { userId: 'u1', name: 'Asha' };
    const checked = validate.validateCourse(COURSE);
    assert.equal(checked.ok, true);

    const dry = await importer.diffAgainstActive(db, checked.course);
    assert.equal(dry.previousVersion, null);
    assert.equal(dry.cards.added, 1);

    const published = await importer.publishCourse(db, checked.course, actor);
    assert.equal(published.counts.cards, 1);
    assert.equal(published.counts.questions, 2);

    const card = await service.getCardForUser(db, 'card-1', 'u1');
    assert.equal(card.questions[0].id, 'q-card-1');
    assert.equal(card.questions[0].feedback, undefined, 'feedback/answer key never sent before submission');
    assert.equal(JSON.stringify(card).includes('Because A'), false);
    assert.equal(JSON.stringify(card).includes('correctOptionIds'), false);

    await service.markCardProgress(db, 'card-1', 'u1', 'in_progress', actor);
    await assert.rejects(
      () => service.markCardProgress(db, 'card-1', 'u1', 'completed', actor),
      /required questions/i,
    );
    const wrong = await service.submitAnswer(db, 'q-card-1', 'u1', 'b', actor);
    assert.equal(wrong.feedback.correct, false);
    assert.equal(wrong.feedback.explanation, 'Because A');
    const right = await service.submitAnswer(db, 'q-card-1', 'u1', 'a', actor);
    assert.equal(right.feedback.correct, true);
    await service.markCardProgress(db, 'card-1', 'u1', 'completed', actor);

    let outline = await service.getOutline(db, 'u1');
    assert.equal(outline.stats.percent, 100);
    assert.equal(outline.sections[0].modules[0].totals.completedCards, 1);
    assert.equal(outline.nextCardId, '');

    const leaderboard = await service.getLeaderboard(db, 'u1');
    assert.equal(leaderboard.rows.length, 1);
    assert.equal(leaderboard.rows[0].isYou, true);
    assert.equal(leaderboard.rows[0].percent, 100);

    // Re-import with the same IDs: completion survives.
    await importer.publishCourse(db, checked.course, actor);
    outline = await service.getOutline(db, 'u1');
    assert.equal(outline.stats.completedCards, 1, 'stable IDs preserve progress across versions');

    // Roll back to the first version.
    const versions = sql.prepare(`SELECT id FROM LmsVersion ORDER BY createdAt, id`).all();
    assert.equal(versions.length, 2);
    const restored = await importer.rollbackVersion(db, versions[0].id, actor);
    assert.equal(restored.unchanged, false);
    assert.equal(sql.prepare(`SELECT title FROM LmsVersion WHERE status = 'active'`).get().title, 'Test Academy');
  });
});

describe('lms bulk module management (real SQLite)', () => {
  it('adds multiple modules at once, rejects duplicate IDs, deletes selected modules and preserves unchanged progress', async () => {
    const { db } = sqliteD1([
      'LmsVersion', 'LmsSection', 'LmsModule', 'LmsChapter', 'LmsCard', 'LmsQuestion',
      'LmsProgress', 'LmsAnswer', 'core_log',
    ]);
    const actor = { userId: 'root-1', name: 'Root' };
    const checked = validate.validateCourse(COURSE);
    assert.equal(checked.ok, true);
    await importer.publishCourse(db, checked.course, actor);

    await service.markCardProgress(db, 'card-1', 'u1', 'in_progress', actor);
    await service.submitAnswer(db, 'q-card-1', 'u1', 'a', actor);
    await service.markCardProgress(db, 'card-1', 'u1', 'completed', actor);

    const m2 = {
      id: 'mod-2', title: 'Second module',
      chapters: [{ id: 'ch-2', title: 'Chapter two', cards: [{ id: 'card-2', title: 'Second card', description: 'Two' }] }],
    };
    const m3 = {
      id: 'mod-3', title: 'Third module',
      chapters: [{ id: 'ch-3', title: 'Chapter three', cards: [{ id: 'card-3', title: 'Third card', output: 'Three' }] }],
    };
    const added = await modulesMod.bulkAddModules(db, 'sec-1', [m2, m3], actor);
    assert.equal(added.addedCounts.modules, 2);
    assert.deepEqual(added.addedModuleIds, ['mod-2', 'mod-3']);
    let outline = await service.getOutline(db, 'u1');
    assert.equal(outline.sections[0].modules.length, 3);
    assert.equal(outline.stats.completedCards, 1, 'unchanged learner progress survives bulk add');

    await assert.rejects(
      () => modulesMod.bulkAddModules(db, 'sec-1', { ...m2, id: 'mod-4' }, actor),
      (e) => e.status === 409 && Array.isArray(e.errors),
      'existing card/chapter IDs are rejected',
    );
    await assert.rejects(
      () => modulesMod.bulkAddModules(db, 'nope', m2, actor),
      (e) => e.status === 404,
    );

    const deleted = await modulesMod.bulkDeleteModules(db, ['mod-2', 'mod-3'], actor);
    assert.deepEqual(deleted.deletedModuleIds, ['mod-2', 'mod-3']);
    outline = await service.getOutline(db, 'u1');
    assert.equal(outline.sections[0].modules.length, 1);
    assert.equal(outline.stats.completedCards, 1, 'remaining module progress survives bulk delete');

    await assert.rejects(
      () => modulesMod.bulkDeleteModules(db, ['mod-1'], actor),
      (e) => e.status === 409,
      'cannot delete the last module',
    );
    await assert.rejects(
      () => modulesMod.bulkDeleteModules(db, [], actor),
      (e) => e.status === 400,
    );
  });
});

describe('lms module edit/export + numeric flow (real SQLite)', () => {
  it('exports canonical v2 JSON, edits a module as a new version, preserves progress and rejects conflicts', async () => {
    const { db } = sqliteD1([
      'LmsVersion', 'LmsSection', 'LmsModule', 'LmsChapter', 'LmsCard', 'LmsQuestion',
      'LmsProgress', 'LmsAnswer', 'core_log',
    ]);
    const actor = { userId: 'root-1', name: 'Root' };
    const v2 = {
      schemaVersion: 2, title: 'Edit Academy', description: 'Fixture',
      sections: [{ id: 'sec-1', title: 'Section', modules: [{
        id: 'mod-1', title: 'Module', quiz: { requiredForCompletion: false, questions: [{
          id: 'q-num', type: 'numeric', prompt: 'Output?', correctValue: 10, tolerance: 1, unit: 't/h',
          explanation: 'Ten plus or minus one.',
        }] },
        chapters: [{ id: 'ch-1', title: 'Chapter', cards: [{
          id: 'card-1', title: 'Card', description: 'Old body', expectedCapture: 'Capture this', rule: 'Rule this',
          questions: [{ id: 'q-card-1', type: 'single_choice', prompt: 'Pick', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], correctOptionIds: ['a'], requiredForCompletion: true }],
        }] }],
      }, {
        id: 'mod-2', title: 'Second', chapters: [{ id: 'ch-2', title: 'Chapter 2', cards: [{ id: 'card-2', title: 'Card 2', description: 'Two' }] }],
      }] }],
    };
    const checked = validate.validateCourse(v2);
    assert.equal(checked.ok, true);
    await importer.publishCourse(db, checked.course, actor);
    await service.markCardProgress(db, 'card-1', 'u1', 'in_progress', actor);
    await service.submitAnswer(db, 'q-card-1', 'u1', 'a', actor);
    await service.markCardProgress(db, 'card-1', 'u1', 'completed', actor);
    const initialNum = await service.submitAnswer(db, 'q-num', 'u1', 10.8, actor);
    assert.equal(initialNum.feedback.correct, true);
    assert.equal(initialNum.feedback.correctValue, 10);
    assert.equal(initialNum.feedback.unit, 't/h');

    const exported = await modulesMod.exportActiveCourse(db);
    assert.equal(exported.course.schemaVersion, 2);
    assert.equal(exported.course.sections[0].modules.length, 2);
    assert.equal(exported.course.sections[0].modules[0].chapters[0].cards[0].expectedCapture, 'Capture this');
    assert.equal(exported.course.sections[0].modules[0].quiz.questions[0].correctValue, 10);

    const source = await modulesMod.getModuleSource(db, 'mod-1');
    assert.equal(source.sectionId, 'sec-1');
    const edited = structuredClone(source.module);
    edited.chapters[0].cards[0].description = 'New body';
    edited.chapters[0].cards.push({
      id: 'card-3', title: 'Added card', description: 'New card body',
      questions: [{ id: 'q-new', type: 'true_false', prompt: 'True?', correctOptionIds: ['true'] }],
    });
    const saved = await modulesMod.updateModule(db, 'mod-1', edited, actor);
    assert.equal(saved.moduleId, 'mod-1');
    let outline = await service.getOutline(db, 'u1');
    assert.equal(outline.stats.completedCards, 1, 'unchanged card progress survives module edit');
    const card = await service.getCardForUser(db, 'card-1', 'u1');
    assert.equal(card.card.description, 'New body');
    assert.equal(card.card.expectedCapture, 'Capture this');
    const quiz = await service.getModuleQuizForUser(db, 'mod-1', 'u1');
    assert.equal(quiz.questions[0].unit, 't/h');
    const freshQuiz = await service.getModuleQuizForUser(db, 'mod-1', 'u2');
    assert.equal(freshQuiz.questions[0].feedback, undefined, 'correctValue stays hidden before submission');
    assert.equal(JSON.stringify(freshQuiz).includes('"correctValue":10'), false);

    const conflict = structuredClone(edited);
    conflict.chapters[0].cards[0].id = 'card-2';
    await assert.rejects(
      () => modulesMod.updateModule(db, 'mod-1', conflict, actor),
      (e) => e.status === 409 && Array.isArray(e.errors),
    );
    await assert.rejects(
      () => modulesMod.updateModule(db, 'mod-1', { ...edited, id: 'mod-9' }, actor),
      (e) => e.status === 400,
    );
    await assert.rejects(
      () => modulesMod.updateModule(db, 'missing', edited, actor),
      (e) => e.status === 404,
    );
    outline = await service.getOutline(db, 'u1');
    assert.equal(outline.sections[0].modules.length, 2);
  });
});

describe('lms frontend + backend surface guards', () => {
  it('migration creates versioned content/progress/answer tables and capture triggers', () => {
    const mig = be('migrations', '0301_lms.sql');
    for (const t of ['LmsVersion', 'LmsSection', 'LmsModule', 'LmsChapter', 'LmsCard', 'LmsQuestion', 'LmsProgress', 'LmsAnswer']) {
      assert.match(mig, new RegExp(`CREATE TABLE IF NOT EXISTS "${t}"`));
      assert.match(mig, new RegExp(`fos_capture_${t}_created`));
    }
    const v2mig = be('migrations', '0307_lms_v2.sql');
    assert.match(v2mig, /expectedCapture/);
    assert.match(v2mig, /ruleNote/);
    assert.ok(existsSync(join(BACKEND_DIR, '..', 'docs', 'lms-course-v2.schema.json')));
  });

  it('routes are Worker-only, root-only import, own-user progress and shared sales read gate', () => {
    const route = be('src', 'worker', 'routes', 'lms.ts');
    assert.match(route, /registerLmsRoutes/);
    assert.match(route, /requireSalesRead/);
    assert.match(route, /requireLmsRoot/);
    assert.match(route, /\/api\/lms\/import/);
    assert.match(route, /dryRun/);
    assert.match(route, /\/api\/lms\/modules\/bulk-add/);
    assert.match(route, /\/api\/lms\/modules\/bulk-delete/);
    assert.match(route, /\/api\/lms\/export/);
    assert.match(route, /\/api\/lms\/modules\/:moduleId\/source/);
    assert.match(route, /\/api\/lms\/modules\/:moduleId\/update/);
    assert.match(route, /notifyLive\(c, \{ type: 'lms'/);
    assert.match(be('src', 'worker.ts'), /registerLmsRoutes\(app\)/);
    assert.match(be('src', 'shared', 'audit-catalog.ts'), /key: 'lms\.imported'/);
    assert.equal(existsSync(join(BACKEND_DIR, 'src', 'routes', 'lms.ts')), false, 'Worker-only; Express stays frozen');
  });

  it('frontend has a full-screen LMS modal workspace, shared tabs, reduced motion and no inline fetch', () => {
    const shell = fe('components', 'lms', 'LmsShell.tsx');
    assert.match(shell, /Sales Academy/);
    assert.match(shell, /Import JSON/);
    for (const tab of ['overview', 'learn', 'progress', 'leaderboard', 'products']) assert.match(shell, new RegExp(`'${tab}'`));
    assert.match(shell, /LmsOverviewTab/);
    assert.doesNotMatch(shell, /lms-shell|lms-aurora/, 'compact shell without decorative wrapper');
    const overview = fe('components', 'lms', 'LmsOverviewTab.tsx');
    assert.match(overview, /LmsProgressRing/);
    assert.match(overview, /Learning path/);
    const style = fe('components', 'lms', 'LmsStyle.tsx');
    assert.match(style, /prefers-reduced-motion/);
    assert.match(style, /lmsStage/);
    assert.doesNotMatch(style, /lmsParticle|lmsAurora|lmsPodium/, 'decorative motion removed');
    const files = [
      'LmsShell.tsx', 'LmsLearnTab.tsx', 'LmsCardStage.tsx', 'LmsQuizStage.tsx',
      'LmsQuestionList.tsx', 'LmsProgressTab.tsx', 'LmsLeaderboardTab.tsx', 'LmsProductsTab.tsx',
      'LmsImportStudio.tsx', 'LmsCurriculumRail.tsx', 'LmsConversation.tsx',
    ];
    for (const f of files) assert.doesNotMatch(fe('components', 'lms', f), /\bfetch\(/, `${f} must not call fetch inline`);
    const studio = fe('components', 'lms', 'LmsImportStudio.tsx');
    assert.match(studio, /<Modal/);
    assert.match(studio, /ConfirmDialog/);
    assert.doesNotMatch(studio, /full title=/, 'compact modal, not full-screen studio');
    assert.match(studio, /Load live JSON/);
    assert.match(studio, /Starter JSON v2/);
    assert.match(studio, /validateLmsImport/);
    const sample = fe('lms', 'sample.ts');
    assert.match(sample, /schemaVersion: 2/);
    assert.match(sample, /id: 'mod-discovery'/);
    assert.match(sample, /id: 'mod-objections'/);
    assert.match(sample, /type: 'numeric'/);
    const questionList = fe('components', 'lms', 'LmsQuestionList.tsx');
    assert.match(questionList, /autoSubmit/);
    assert.match(questionList, /pickAuto/);
    assert.match(questionList, /type: 'numeric'|isNumeric/);
    assert.doesNotMatch(questionList, /Check answer/, 'single-choice selection submits automatically');
    const editor = fe('components', 'lms', 'LmsModuleEditor.tsx');
    assert.match(editor, /updateLmsModule/);
    const cardStage = fe('components', 'lms', 'LmsCardStage.tsx');
    assert.match(cardStage, /expectedCapture/);
    assert.match(cardStage, /What to capture in CRM/);
    const manager = fe('components', 'lms', 'LmsModuleManager.tsx');
    assert.match(manager, /bulkAddLmsModules/);
    assert.match(manager, /bulkDeleteLmsModules/);
    assert.match(manager, /LmsModuleEditor/);
    assert.match(manager, /fetchLmsModuleSource/);
    assert.match(manager, /Type="checkbox"|type="checkbox"/);
    assert.match(shell, /LmsModuleManager/);
    assert.match(shell, /<Modal\s+full/, 'LMS opens as a full-screen shared Modal like the workflow builder');
    assert.match(shell, /onClose={onClose}/);
    assert.doesNotMatch(shell, /--lms-sticky-top|--lms-header-h|findChrome/, 'full-screen modal owns its scroll layout');
    const workspace = fe('components', 'SalesWorkspace.tsx');
    assert.match(workspace, /lmsOpen && <LmsShell onClose={closeLms} \/>/);
    assert.doesNotMatch(workspace, /active === "lms" && <LmsShell/);
    const salesHead = fe('views', 'workspace', 'SalesHeadDashboard.tsx');
    assert.match(salesHead, /lmsOpen && <LmsShell onClose={closeLms} \/>/);
    const learn = fe('components', 'lms', 'LmsLearnTab.tsx');
    assert.match(learn, /lms-sidebar-pane/);
    assert.match(learn, /lms-reader-pane/);
    assert.match(learn, /overflow-y-scroll/);
    assert.match(learn, /grid-rows-\[minmax\(0,1fr\)\]/);
    assert.match(style, /\.lms-sidebar-pane/);
    assert.match(style, /min-height: 0/);
    assert.doesNotMatch(style, /100dvh|--lms-sticky-top/, 'no viewport-sticky math inside the full-screen modal');
    const products = fe('components', 'lms', 'LmsProductsTab.tsx');
    assert.match(products, /import SalesProductsTab/);
    assert.match(products, /return <SalesProductsTab \/>/);
    assert.doesNotMatch(products, /lms-surface|Product knowledge library/, 'no extra wrapper chrome');
    const api = fe('lms', 'api.ts');
    assert.match(api, /\/lms\/import/);
    assert.match(api, /\/lms\/leaderboard/);
    const tabs = fe('sales', 'tabs.ts');
    assert.match(tabs, /label: "LMS"/);
    assert.match(tabs, /products: "lms"/);
    assert.match(tabs, /lmsOpen/);
    assert.match(tabs, /if \(t === "lms"\)/);
  });
});
