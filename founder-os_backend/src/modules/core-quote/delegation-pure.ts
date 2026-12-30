// core-quote/delegation-pure.ts — sync-only escalation rules.
import { httpError } from './pure';

export const DELEGATION_REMARK_MAX = 1000;

export function cleanDelegationRemark(value: unknown): string {
  const remark = String(value ?? '').replace(/\r\n/g, '\n').trim();
  if (!remark) throw httpError('Add a delegation remark explaining why this quotation is being escalated', 400);
  if (remark.length > DELEGATION_REMARK_MAX) {
    throw httpError(`Delegation remark must be ${DELEGATION_REMARK_MAX} characters or fewer`, 400);
  }
  return remark;
}

export function delegationAction(currentExists: boolean): 'escalated' | 're_delegated' {
  return currentExists ? 're_delegated' : 'escalated';
}

export function assertDelegatableQuote(status: unknown): void {
  if (String(status ?? '') !== 'sent') {
    throw httpError('Only active sent quotations can be escalated', 409);
  }
}

export function delegationConflict(): Error {
  return httpError('This quotation’s escalation changed at the same moment — reload it and try again', 409);
}
