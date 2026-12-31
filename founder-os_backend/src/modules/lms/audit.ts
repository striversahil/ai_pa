// modules/lms/audit.ts — business events for LMS (core_log only).
import { logInBatch, writeLog, type LogEntry } from '../../shared/core-log';

export function lmsImportEntry(actor: { userId: string; name: string }, versionId: string, action: string, extra: Record<string, unknown> = {}): LogEntry {
  return {
    domain: 'lms', entityType: 'lms_version', entityId: versionId,
    action, eventType: 'lms.imported', actorType: actor?.userId ? 'USER' : 'SYSTEM',
    actorId: actor?.userId || '', actorName: actor?.name || '', source: 'UI',
    note: action === 'rollback' ? 'LMS version restored' : 'LMS curriculum published',
    changes: { action, ...extra },
  };
}

export function withLmsImportAudit(db: any, statements: any[], actor: { userId: string; name: string }, versionId: string, action: string, extra: Record<string, unknown> = {}) {
  return logInBatch(db, statements, lmsImportEntry(actor, versionId, action, extra));
}

export async function recordCardProgress(db: any, actor: any, cardId: string, status: string) {
  await writeLog(db, {
    domain: 'lms', entityType: 'lms_card', entityId: cardId,
    action: status === 'completed' ? 'completed' : 'viewed',
    eventType: 'lms.progress_recorded', actorType: 'USER',
    actorId: actor?.userId || '', actorName: actor?.name || '', source: 'UI',
    changes: { cardId, status },
  });
}

export async function recordQuestionAnswer(db: any, actor: any, questionId: string, correct: boolean, graded: boolean) {
  await writeLog(db, {
    domain: 'lms', entityType: 'lms_question', entityId: questionId,
    action: 'answered', eventType: 'lms.question_answered', actorType: 'USER',
    actorId: actor?.userId || '', actorName: actor?.name || '', source: 'UI',
    changes: { questionId, correct, graded },
  });
}
