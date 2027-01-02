// VisitHistoryCard — pending visits only: checked in and checked out, with no
// visit report filed yet. Complete the write-up from here; filed visits hide.
import { ClipboardList, Pencil, Plus } from "lucide-react";
import { formatDateLabel, formatDateTime, statusMeta } from "../../lib/format";
import { Badge, Card, EmptyState } from "../UI";

interface HistoryRow {
  id: string;
  status: string;
  rawStatus?: string;
  day: string;
  clientName?: string;
  checkinAt?: string;
  checkoutAt?: string;
  visitId?: string;
  visitStatus?: string;
}

const VISIT_STATUS: Record<string, { label: string; tone: string }> = {
  draft: { label: "Pending review", tone: "warning" },
  needs_review: { label: "Needs review", tone: "warning" },
  pending_sync: { label: "Saved on phone", tone: "muted" },
  confirmed: { label: "Confirmed", tone: "success" },
  discarded: { label: "Discarded", tone: "muted" },
};

export default function VisitHistoryCard({ history, activeId, onEdit }: {
  history: HistoryRow[];
  activeId?: string | null;
  onEdit?: (sessionId: string) => void;
}) {
  return (
    <Card className="form-card">
      <div className="form-card-head">
        <div><p className="eyebrow">Needs completion</p><h3>Pending visits</h3></div>
        {history.length > 0 && <Badge tone="muted">{history.length}</Badge>}
      </div>
      {history.length === 0 ? (
        <EmptyState icon={<ClipboardList size={20} />} title="No pending visits">
          Checked-out visits without a filed visit report will appear here.
        </EmptyState>
      ) : (
        <div className="record-list">
          {history.slice(0, 50).map((visit) => {
            const meta = statusMeta(visit.status);
            const closed = (visit.rawStatus ?? (visit.status === "approved" ? "completed" : visit.status)) === "completed";
            const visitMeta = visit.visitStatus ? VISIT_STATUS[visit.visitStatus] : null;
            const locked = visit.visitStatus === "confirmed" || visit.visitStatus === "discarded";
            const canEditVisit = !!onEdit && !locked && !!visit.visitId && (
              visit.visitStatus === "draft" || visit.visitStatus === "needs_review" || visit.visitStatus === "pending_sync"
            );
            const canAddVisit = !!onEdit && !locked && !visit.visitId && closed;
            return (
              <div className="record-row" key={visit.id}>
                <div className="record-main">
                  <div className="record-top">
                    <strong>{visit.clientName || formatDateLabel(visit.day)}</strong>
                    <Badge tone={meta.tone}>{visit.status === "completed" || visit.status === "approved" ? "Checked out" : meta.label}</Badge>
                  </div>
                  <div className="record-meta">
                    {visit.clientName ? `${formatDateLabel(visit.day)} · ` : ""}
                    In {formatDateTime(visit.checkinAt)} · Out {visit.checkoutAt ? formatDateTime(visit.checkoutAt) : "open"}
                  </div>
                  <div className="record-sub">
                    {visitMeta ? <Badge tone={visitMeta.tone}>{visitMeta.label}</Badge> : null}
                    {!visit.visitId ? <Badge tone="muted">Visit details pending</Badge> : null}
                    {activeId === visit.id ? <Badge tone="teal">Open below</Badge> : null}
                    {canEditVisit ? (
                      <button type="button" className="chip-btn" onClick={() => onEdit?.(visit.id)}>
                        <Pencil size={12} /> Complete visit
                      </button>
                    ) : null}
                    {canAddVisit ? (
                      <button type="button" className="chip-btn" onClick={() => onEdit?.(visit.id)}>
                        <Plus size={12} /> Complete visit
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
