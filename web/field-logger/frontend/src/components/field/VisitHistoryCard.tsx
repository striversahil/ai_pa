// VisitHistoryCard — the field staffer's own checked-in visits, newest first.
import { ClipboardList } from "lucide-react";
import { formatDateLabel, formatDateTime, statusMeta } from "../../lib/format";
import { Badge, Card, EmptyState } from "../UI";

export default function VisitHistoryCard({ history }: {
  history: Array<{ id: string; status: string; day: string; clientName?: string; checkinAt?: string; checkoutAt?: string }>;
}) {
  return (
    <Card className="form-card">
      <div className="form-card-head">
        <div><p className="eyebrow">Your record</p><h3>My visits</h3></div>
        {history.length > 0 && <Badge tone="muted">{history.length}</Badge>}
      </div>
      {history.length === 0 ? (
        <EmptyState icon={<ClipboardList size={20} />} title="No visits filed yet">
          Your checked-in visits, times and review status will appear here.
        </EmptyState>
      ) : (
        <div className="record-list">
          {history.slice(0, 10).map((visit) => {
            const meta = statusMeta(visit.status);
            return (
              <div className="record-row" key={visit.id}>
                <div className="record-main">
                  <div className="record-top">
                    <strong>{visit.clientName || formatDateLabel(visit.day)}</strong>
                    <Badge tone={meta.tone}>{visit.status === "completed" ? "Checked out" : meta.label}</Badge>
                  </div>
                  <div className="record-meta">
                    {visit.clientName ? `${formatDateLabel(visit.day)} · ` : ""}
                    In {formatDateTime(visit.checkinAt)} · Out {visit.checkoutAt ? formatDateTime(visit.checkoutAt) : "open"}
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
