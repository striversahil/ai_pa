// ExpenseHistoryCard — the staffer's daily reports, proofs and review notes.
import { Paperclip, Wallet } from "lucide-react";
import type { ExpenseHead, FieldExpense } from "../../lib/types";
import { EXPENSE_HEADS, EXPENSE_HEAD_LABELS } from "../../lib/types";
import { formatDateLabel, money, statusMeta } from "../../lib/format";
import { Badge, Card, EmptyState, Notice } from "../UI";

const HEAD_FIELD: Record<ExpenseHead, "fares" | "hotelStay" | "outstationMeal"> = {
  fares: "fares", hotel: "hotelStay", meal: "outstationMeal",
};

export default function ExpenseHistoryCard({ history, uploading, finalizing, onAttach, onFinalize, onOpen }: {
  history: FieldExpense[];
  uploading: string | null;
  finalizing: string | null;
  onAttach: (expenseId: string, head: ExpenseHead, files: File[]) => void;
  onFinalize: (expenseId: string) => void;
  onOpen: (receiptId: string, name: string) => void;
}) {
  return (
    <Card className="form-card">
      <div className="form-card-head">
        <div><p className="eyebrow">Your record</p><h3>My expenses</h3></div>
        {history.length > 0 && <Badge tone="muted">{history.length}</Badge>}
      </div>
      {history.length === 0 ? (
        <EmptyState icon={<Wallet size={20} />} title="No expenses filed yet">
          Your daily reports and their review status will appear here.
        </EmptyState>
      ) : (
        <div className="record-list">
          {history.slice(0, 10).map((report) => {
            const meta = statusMeta(report.status);
            const isDraft = report.status === "draft";
            return (
              <div className="record-row" key={report.id}>
                <div className="record-main">
                  <div className="record-top">
                    <strong>{report.dealerName}</strong>
                    <span className="record-amount">{money(report.total)}</span>
                  </div>
                  <p className="record-meta">{formatDateLabel(report.day)} · {report.fromPlace} → {report.toPlace}</p>
                  <div className="record-sub">
                    <Badge tone={meta.tone}>{isDraft ? "Proof pending" : meta.label}</Badge>
                    <span className="record-chip">Fares {money(report.fares)}</span>
                    <span className="record-chip">Hotel {money(report.hotelStay)}</span>
                    <span className="record-chip">Meal {money(report.outstationMeal)}</span>
                  </div>
                  {report.reviewNote && (
                    <Notice tone={report.status === "rejected" ? "error" : "info"}>
                      <strong>Review:</strong> {report.reviewNote}
                    </Notice>
                  )}
                  {(report.receipts.length > 0 || !isDraft) && (
                    <div className="record-actions">
                      {report.receipts.map((receipt) => (
                        <button type="button" key={receipt.id} className="chip-btn" onClick={() => onOpen(receipt.id, receipt.name)}>
                          <Paperclip size={12} /> {EXPENSE_HEAD_LABELS[receipt.head as ExpenseHead] ?? "Proof"}: {receipt.name}
                        </button>
                      ))}
                    </div>
                  )}
                  {isDraft && (
                    <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
                      {EXPENSE_HEADS.map((head) => {
                        const amount = Number(report[HEAD_FIELD[head]] || 0);
                        if (amount <= 0) return null;
                        const hasProof = report.receipts.some((r) => r.head === head);
                        return (
                          <div key={head} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <span className="record-chip">{EXPENSE_HEAD_LABELS[head]}{hasProof ? " · proof added" : " · proof needed"}</span>
                            <label className="chip-btn upload-label" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                              {uploading === report.id ? "Uploading…" : <><Paperclip size={12} /> Add proof</>}
                              <input
                                type="file"
                                hidden
                                multiple
                                accept=".pdf,.jpg,.jpeg,.png,.webp"
                                disabled={uploading === report.id}
                                onChange={(e) => {
                                  const files = Array.from(e.target.files ?? []);
                                  e.target.value = "";
                                  if (files.length) onAttach(report.id, head, files);
                                }}
                              />
                            </label>
                          </div>
                        );
                      })}
                      <button
                        type="button"
                        className="chip-btn"
                        disabled={finalizing === report.id || uploading === report.id}
                        onClick={() => onFinalize(report.id)}
                      >
                        {finalizing === report.id ? "Submitting…" : "Submit for review"}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
