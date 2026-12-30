"use client";

// Compact escalation indicator for the quotation action row. It never adds a
// block above the document; clicking it opens the full remark/history dialog.
import React, { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Button, Modal } from "@/components/ui";
import type { QuoteDelegation, QuoteDelegationEvent } from "@/core-quote/delegation-types";
import QuoteDelegationHistory from "./QuoteDelegationHistory";

const BUTTON = "inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-500/15 dark:text-indigo-300";

export default function QuoteDelegationIndicator({
  current, history = [], quoteStatus, onEscalate,
}: {
  current?: QuoteDelegation | null;
  history?: QuoteDelegationEvent[];
  quoteStatus: string;
  onEscalate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const active = current && quoteStatus === "sent" ? current : null;
  if (!active && history.length === 0) return null;
  return (
    <>
      <button
        type="button"
        className={BUTTON}
        onClick={() => setOpen(true)}
        title={active?.remark || "View delegation history"}
      >
        {active ? (
          <>
            <ArrowRight className="h-3.5 w-3.5" />
            <span className="max-w-[190px] truncate">Escalated to {active.delegateName}</span>
          </>
        ) : "Delegation history"}
      </button>
      {open ? (
        <Modal title="Delegation history" subtitle={active ? `Currently with ${active.delegateName}` : "Closed delegation"} onClose={() => setOpen(false)}>
          <div className="space-y-4">
            <QuoteDelegationHistory current={current} history={history} quoteStatus={quoteStatus} compact />
            <div className="flex justify-end gap-2 border-t border-[var(--border-card)] pt-3">
              {quoteStatus === "sent" && onEscalate ? (
                <Button size="sm" variant="primary" icon={<ArrowRight size={13} />} onClick={() => { setOpen(false); onEscalate(); }}>
                  {current ? "Re-delegate" : "Escalate To"}
                </Button>
              ) : null}
              <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>Close</Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
