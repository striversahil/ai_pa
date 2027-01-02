// VisitTab — check-in starts the client visit; visit details can be written
// before or after check-out and edited until the CRM confirms the report.
// All actions write locally first so the flow works with no network.
import { useEffect, useMemo } from "react";
import type { FieldStore } from "../../hooks/useFieldStore";
import { Badge, Notice } from "../UI";
import CheckInCard from "./CheckInCard";
import VisitForm from "./VisitForm";
import VisitSessionCard from "./VisitSessionCard";
import VisitHistoryCard from "./VisitHistoryCard";

export default function VisitTab({ store }: { store: FieldStore }) {
  const session = store.session;
  const visit = session?.visitId ? store.visits[session.visitId] : undefined;
  const visitStatus = visit?.status ?? "";
  const visitEditable = !visit || visitStatus === "draft" || visitStatus === "needs_review" || visitStatus === "pending_sync";
  const visitConfirmed = visitStatus === "confirmed";
  const visitDiscarded = visitStatus === "discarded";

  // Keep the tab awake while a visit is open so foreground GPS stays live.
  useEffect(() => {
    if (!session || session.status !== "active") return;
    let lock: any = null;
    let released = false;
    const acquire = async () => {
      try {
        const nav: any = navigator;
        if (nav.wakeLock?.request) lock = await nav.wakeLock.request("screen");
      } catch { /* unsupported or denied */ }
    };
    const onVisible = () => { if (document.visibilityState === "visible") void acquire(); };
    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      released = true;
      document.removeEventListener("visibilitychange", onVisible);
      try { if (!released || lock) void lock?.release?.(); } catch { /* ignore */ }
    };
  }, [session?.id, session?.status]);

  const history = useMemo(() => {
    const rows = [...store.history];
    if (session && !rows.some((r) => r.id === session.id)) rows.unshift(session);
    // "My visits" is now strictly the pending queue: checked in + checked out
    // with no field-visit report filed yet. Complete them via the form.
    return rows
      .filter((s) => s.status === "completed" && !s.visitId)
      .map((s) => {
      const v = s.visitId ? store.visits[s.visitId] : undefined;
      return {
        id: s.id,
        status: s.status === "completed" ? "approved" : s.status,
        rawStatus: s.status,
        day: String(s.checkinAt || s.createdAt || "").slice(0, 10),
        clientName: s.clientName,
        checkinAt: s.checkinAt,
        checkoutAt: s.checkoutAt,
        visitId: s.visitId || "",
        visitStatus: v?.status ?? (s.visitId ? "" : ""),
      };
    });
  }, [store.history, store.visits, session]);

  const visitPending = Boolean(session?.visitId) && (session?.visitSync === "pending" || visitStatus === "pending_sync");

  return (
    <div className="stack gap-16">
      {!session && <CheckInCard store={store} />}
      {session && <VisitSessionCard store={store} session={session} />}

      {session && visitEditable && (
        <VisitForm key={`${session.id}:${session.visitId || "new"}`} store={store} session={session} />
      )}

      {session?.status === "active" && session.visitId && visitEditable && (
        <Notice tone={visitPending ? "info" : "success"}>
          <strong>{visitPending ? "Visit saved on this phone." : "Visit filed — pending review."}</strong>{" "}
          {visitPending
            ? "The visit and check-out sync in order when the network returns. You can still edit the details below."
            : "You can edit the visit details below until the CRM confirms the report."}
        </Notice>
      )}

      {session?.status === "active" && session.visitId && visitConfirmed && (
        <Notice tone="success">
          <strong>Report confirmed.</strong> The visit details are locked; check out when you leave the client.
        </Notice>
      )}
      {session?.status === "active" && session.visitId && visitDiscarded && (
        <Notice tone="warning">
          <strong>Report discarded by the sales desk.</strong> Check in again to file a fresh visit.
        </Notice>
      )}

      {session?.status === "active" && session.visitId && (
        <div className="row wrap" style={{ justifyContent: "center" }}>
          <Badge tone={visitPending ? "warning" : "success"}>
            {visitPending ? "Visit · waiting to sync" : `Visit · ${visitStatus === "needs_review" ? "needs review" : "filed for review"}`}
          </Badge>
          {!store.online && <Badge tone="warning">Offline</Badge>}
        </div>
      )}

      {session?.status === "completed" && (
        <Notice tone={session.checkoutSync === "pending" ? "info" : "success"}>
          {session.checkoutSync === "pending"
            ? "Checked out on this phone. Check-out will sync automatically when the network returns."
            : visitConfirmed
              ? "Checked out — the visit report is confirmed and locked."
              : "Checked out — you can still add or edit the visit details below."}
        </Notice>
      )}

      <VisitHistoryCard history={history} activeId={session?.id ?? null} onEdit={(id) => store.editSession(id)} />
    </div>
  );
}
