// core-quote/delegation-types.ts — current delegate + append-only escalation history.
// FE mirror: founder-os_frontend/src/core-quote/delegation-types.ts.

export interface QuoteDelegation {
  quoteId: string;
  delegateMemberId: string;
  delegateUserId: string;
  delegateName: string;
  delegateDesignation: string;
  delegatedByUserId: string;
  delegatedByName: string;
  remark: string;
  delegatedAt: string;
  version: number;
  updatedAt: string;
}

export interface QuoteDelegationEvent {
  id: string;
  quoteId: string;
  action: 'escalated' | 're_delegated' | 'closed';
  fromMemberId: string;
  fromUserId: string;
  fromName: string;
  toMemberId: string;
  toUserId: string;
  toName: string;
  toDesignation: string;
  actorUserId: string;
  actorName: string;
  remark: string;
  createdAt: string;
}

export interface QuoteDelegationView {
  current: QuoteDelegation | null;
  history: QuoteDelegationEvent[];
}

export interface EligibleDelegate {
  memberId: string;
  userId: string;
  name: string;
  designation: string;
  department: string;
}
