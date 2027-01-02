// VisitSessionCard — the active / just-completed client visit header.
// Shows check-in and check-out points, sync state, and the check-out action.
import { useState } from "react";
import { CheckCircle2, Clock, FileText, LogOut, MapPin, RefreshCw, RotateCcw, XCircle } from "lucide-react";
import type { FieldStore } from "../../hooks/useFieldStore";
import type { LocalSession } from "../../lib/offline";
import { coordLabel, type GeoFix } from "../../lib/geo";
import { formatDateTime } from "../../lib/format";
import { Badge, Button, Card, Notice } from "../UI";

function mapsHref(lat: number | null | undefined, lon: number | null | undefined): string | null {
  if (typeof lat !== "number" || typeof lon !== "number") return null;
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
}

export default function VisitSessionCard({ store, session }: { store: FieldStore; session: LocalSession }) {
  const [checkingOut, setCheckingOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = session.status === "active";
  const completed = session.status === "completed";
  const visit = session.visitId ? store.visits[session.visitId] : undefined;
  const visitPending = session.visitSync === "pending";
  const visitError = store.queue.find((q) => q.sessionId === session.id
    && (q.kind === "visit" || q.kind === "visit-update") && q.error);
  const checkoutError = store.queue.find((q) => q.sessionId === session.id && q.kind === "checkout" && q.error);
  const attachmentErrors = store.attachments.filter((att) => att.sessionId === session.id && att.status === "error");

  const checkout = async () => {
    setCheckingOut(true);
    setError(null);
    try {
      // Tap time is the checkout timestamp; use the latest known GPS without waiting.
      const loc = store.location;
      const fresh = !!loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon)
        && (loc.lat !== 0 || loc.lon !== 0)
        && Date.now() - Date.parse(loc.capturedAt || "") <= 10 * 60_000;
      const fix: GeoFix | null = fresh && loc
        ? { lat: loc.lat, lon: loc.lon, accuracy: loc.accuracy, capturedAt: loc.capturedAt }
        : null;
      await store.checkOut(fix);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not check out");
    } finally {
      setCheckingOut(false);
    }
  };

  const cancel = async () => {
    setError(null);
    try { await store.cancelSession(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not cancel check-in"); }
  };

  const inHref = mapsHref(session.checkinLat, session.checkinLon);
  const outHref = mapsHref(session.checkoutLat, session.checkoutLon);

  return (
    <Card className="form-card">
      <div className="form-card-head">
        <div>
          <p className="eyebrow">{completed ? "Visit closed" : "Checked in"}</p>
          <h3>{session.clientName}</h3>
        </div>
        <Badge tone={completed ? "success" : "teal"}>
          {completed ? <CheckCircle2 size={11} /> : <MapPin size={11} />}
          {completed ? "Checked out" : "Active"}
        </Badge>
      </div>

      <div className="session-meta">
        <div>
          <span><Clock size={13} /> Check-in</span>
          <strong>{formatDateTime(session.checkinAt)}</strong>
          <small>
            {session.checkinLat === 0 && session.checkinLon === 0
              ? "GPS unavailable at check-in"
              : inHref ? <a className="text-link" href={inHref} target="_blank" rel="noreferrer">{coordLabel(session.checkinLat, session.checkinLon)}</a>
                : coordLabel(session.checkinLat, session.checkinLon)}
            {session.checkinAccuracy ? ` · ±${Math.round(session.checkinAccuracy)} m` : ""}
          </small>
        </div>
        <div>
          <span><Clock size={13} /> Check-out</span>
          <strong>{session.checkoutAt ? formatDateTime(session.checkoutAt) : "Not yet"}</strong>
          <small>
            {completed ? (
              outHref ? <a className="text-link" href={outHref} target="_blank" rel="noreferrer">{coordLabel(session.checkoutLat, session.checkoutLon)}</a>
                : (session.checkoutGps === "unavailable" ? "GPS unavailable at check-out" : coordLabel(session.checkoutLat, session.checkoutLon))
            ) : "Closes the client visit"}
          </small>
        </div>
        <div>
          <span><FileText size={13} /> Visit report</span>
          <strong>{session.visitId
            ? visitPending || visit?.status === "pending_sync" ? "Saved on phone"
              : visit?.status === "confirmed" ? "Confirmed"
                : visit?.status === "discarded" ? "Discarded"
                  : visit?.status === "needs_review" ? "Needs review" : "Filed — pending review"
            : "Not filed"}</strong>
          <small>{session.visitId ? (session.visitFiledAt ? formatDateTime(session.visitFiledAt) : "Editable below") : "Fill the form below — before or after check-out"}</small>
        </div>
        <div>
          <span><RefreshCw size={13} /> Sync</span>
          <strong>{store.online ? (store.syncing ? "Syncing…" : "Phone → server") : "Offline"}</strong>
          <small>{store.online ? "Queued writes replay in order" : "Will sync when network returns"}</small>
        </div>
      </div>

      {visitError && (
        <div style={{ marginTop: 14 }}>
          <Notice tone="error">Visit not accepted: {visitError.error}. Fix the details below and save again.</Notice>
          <div style={{ marginTop: 8 }}>
            <Button variant="secondary" icon={<RotateCcw size={15} />} onClick={() => void store.revertVisit(session.id)}>Clear failed attempt</Button>
          </div>
        </div>
      )}
      {attachmentErrors.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <Notice tone="error">{attachmentErrors.length} attachment{attachmentErrors.length === 1 ? "" : "s"} could not upload: {attachmentErrors[0].error}. Remove or retry sync below.</Notice>
        </div>
      )}
      {checkoutError && (
        <div style={{ marginTop: 14 }}>
          <Notice tone="error">Check-out not accepted: {checkoutError.error}</Notice>
          <div style={{ marginTop: 8 }}>
            <Button variant="secondary" icon={<RefreshCw size={15} />} onClick={() => void store.retrySync()}>Retry sync</Button>
          </div>
        </div>
      )}

      {error && <Notice tone="error">{error}</Notice>}

      {active && (
        <div style={{ marginTop: 16 }}>
          <Button size="lg" className="btn-block" loading={checkingOut} icon={<LogOut size={18} />} onClick={() => void checkout()}>
            Check out of {session.clientName}
          </Button>
          <p className="muted" style={{ marginTop: 8, fontSize: 11, textAlign: "center" }}>
            Check-out records your time immediately (GPS is best-effort). You can still add or edit the visit details afterwards.
          </p>
        </div>
      )}

      {active && !session.visitId && (
        <div style={{ marginTop: 14 }}>
          <Button variant="ghost" icon={<XCircle size={15} />} onClick={() => void cancel()}>Cancel check-in</Button>
        </div>
      )}

      {completed && (
        <div style={{ marginTop: 16 }}>
          <Button size="lg" className="btn-block" icon={<MapPin size={18} />} onClick={() => store.startNextVisit()}>
            Start next visit
          </Button>
        </div>
      )}
    </Card>
  );
}
