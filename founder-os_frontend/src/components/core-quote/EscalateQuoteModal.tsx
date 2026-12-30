"use client";

// EscalateQuoteModal — transfer follow-up ownership of a sent quotation to
// an eligible Employee Master person, with a mandatory reason. Handles both
// first escalation and re-delegation; the server re-checks access and version.
import React, { useCallback, useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Button, Modal, SearchSelect, type SearchOption } from "@/components/ui";
import { useLiveQuery } from "@/hooks/useLiveData";
import { useUnsavedWork } from "@/hooks/useUnsavedWork";
import { QUOTE_EVENTS, escalateQuote, fetchEligibleDelegates, fetchQuoteDelegation } from "@/core-quote/api";
import type { EligibleDelegate, QuoteDelegationView } from "@/core-quote/delegation-types";
import QuoteDelegationHistory from "./QuoteDelegationHistory";

export default function EscalateQuoteModal({
  quoteId, quoteNo, clientName, initialView, onClose, onDone,
}: {
  quoteId: string;
  quoteNo?: string;
  clientName?: string;
  initialView?: QuoteDelegationView | null;
  onClose: () => void;
  onDone: (view: QuoteDelegationView) => void;
}) {
  const viewQ = useLiveQuery(useCallback(() => fetchQuoteDelegation(quoteId), [quoteId]), {
    events: QUOTE_EVENTS, deps: [quoteId],
  });
  const delegatesQ = useLiveQuery(useCallback(() => fetchEligibleDelegates(), []), { events: [], deps: [] });
  const view = viewQ.data ?? initialView ?? null;
  const current = view?.current ?? null;
  const [targetUserId, setTargetUserId] = useState("");
  const [remark, setRemark] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const dirty = !!(targetUserId || remark.trim());
  useUnsavedWork(`quote-escalate:${quoteId}`, dirty && !busy);

  const candidates = useMemo<EligibleDelegate[]>(
    () => (delegatesQ.data?.delegates ?? []).filter((d) => d.userId !== current?.delegateUserId),
    [delegatesQ.data, current?.delegateUserId],
  );
  const options = useMemo<SearchOption[]>(() => candidates.map((d) => ({
    value: d.userId,
    label: `${d.name}${d.designation ? ` · ${d.designation}` : ""}`,
    hint: d.department,
  })), [candidates]);
  const loading = (!view && viewQ.loading) || (delegatesQ.loading && !delegatesQ.data);
  const canSubmit = !busy && !!targetUserId && !!remark.trim();

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true); setErr("");
    try {
      const res = await escalateQuote(quoteId, {
        userId: targetUserId, remark: remark.trim(), expectedVersion: current?.version ?? 0,
      });
      onDone(res.delegation);
      onClose();
    } catch (e: any) {
      setErr(String(e?.message || "Could not escalate this quotation"));
      viewQ.refresh();
    } finally { setBusy(false); }
  };

  return (
    <Modal
      title={current ? "Re-delegate quotation" : "Escalate quotation"}
      subtitle={`${quoteNo ? `${quoteNo} · ` : ""}${clientName || "Quotation"}`}
      onClose={onClose}
    >
      <div className="space-y-4">
        {loading ? <p className="text-xs text-[var(--text-secondary)]">Loading eligible employees…</p> : null}
        {viewQ.error ? <p className="text-xs font-semibold text-[var(--color-danger)]">Could not load the current delegation.</p> : null}
        <QuoteDelegationHistory current={current} history={view?.history ?? []} quoteStatus="sent" compact />
        <div className="space-y-1.5">
          <label htmlFor="quote-escalate-to" className="block text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">
            Escalate to <span className="text-rose-500">*</span>
          </label>
          <SearchSelect
            id="quote-escalate-to"
            value={targetUserId}
            options={options}
            onChange={setTargetUserId}
            placeholder={loading ? "Loading…" : candidates.length ? "Search employee or MD/management login…" : "No eligible recipient available"}
            clearLabel={null}
            disabled={busy || loading || candidates.length === 0}
          />
          <p className="text-[10px] text-[var(--text-tertiary)]">
            Active employees and MD/management logins that already have quotation or Management Panel access appear here.
          </p>
        </div>
        <label className="block space-y-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">
            Delegation remark <span className="text-rose-500">*</span>
          </span>
          <textarea
            autoFocus
            rows={3}
            maxLength={1000}
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
            placeholder="Why is this quotation being escalated, and what follow-up do you need?"
            className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-brand-indigo"
            disabled={busy}
          />
          <span className="block text-right text-[10px] text-[var(--text-tertiary)]">{remark.length}/1000</span>
        </label>
        {err ? <p role="alert" className="text-xs font-semibold text-[var(--color-danger)]">{err}</p> : null}
        <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--border-card)] pt-3">
          <Button size="sm" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button size="sm" variant="primary" icon={<ArrowRight size={13} />} onClick={() => { void submit(); }} disabled={!canSubmit}>
            {busy ? "Saving…" : current ? "Re-delegate" : "Escalate"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
