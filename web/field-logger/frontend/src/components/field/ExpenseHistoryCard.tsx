// ExpenseHistoryCard — the staffer's daily reports, proofs and review notes.
import { FileText, Loader2, Paperclip, Wallet } from "lucide-react";
import type { FieldExpense } from "../../lib/api";
import { formatDateLabel, money, statusMeta } from "../../lib/format";
import { Badge, Card, EmptyState, Notice } from "../UI";

export default function ExpenseHistoryCard({ history, uploading, onAttach, onOpen }: {
  history: FieldExpense[];
  uploading: string | null;
  onAttach: (expenseId: string, file: File | undefined) => void;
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
            return (
              <div className="record-row" key={report.id}>
                <div className="record-main">
                  <div className="record-top">
                    <strong>{report.dealerName}</strong>
                    <span className="record-amount">{money(report.total)}</span>
                  </div>
                  <p className="record-meta">{formatDateLabel(report.day)} · {report.fromPlace} → {report.toPlace}</p>
                  <div className="record-sub">
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                    <span className="record-chip">Local {money(report.localFares)}</span>
                    <span className="record-chip">Station {money(report.stationFares)}</span>
                    <span className="record-chip">Hotel {money(report.hotelStay)}</span>
                    <span className="record-chip">Meal {money(report.outstationMeal)}</span>
                  </div>
                  {report.reviewNote && (
                    <Notice tone={report.status === "rejected" ? "error" : "info"}>
                      <strong>Review:</strong> {report.reviewNote}
                    </Notice>
                  )}
                  {(report.receipts.length > 0 || report.status === "pending") && (
                    <div className="record-actions">
                      {report.receipts.map((receipt) => (
                        <button type="button" key={receipt.id} className="chip-btn" onClick={() => onOpen(receipt.id, receipt.name)}>
                          <FileText size={12} /> {receipt.name}
                        </button>
                      ))}
                      {report.status === "pending" && (
                        <label className="chip-btn upload-label">
                          {uploading === report.id
                            ? <><Loader2 className="spin" size={12} /> Uploading…</>
                            : <><Paperclip size={12} /> Attach proof</>}
                          <input
                            type="file"
                            hidden
                            accept=".pdf,.jpg,.jpeg,.png,.webp"
                            disabled={uploading === report.id}
                            onChange={(e) => { onAttach(report.id, e.target.files?.[0]); e.target.value = ""; }}
                          />
                        </label>
                      )}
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
