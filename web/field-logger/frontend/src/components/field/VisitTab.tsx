// VisitTab — check-in gates the visit form, check-out closes the client visit.
// All actions write locally first so the flow works with no network; sync
// replays check-in → visit → check-out in order.
import { useEffect, useMemo } from "react";
import type { FieldStore } from "../../hooks/useFieldStore";
import { Badge, Notice } from "../UI";
import CheckInCard from "./CheckInCard";
import VisitForm from "./VisitForm";
import VisitSessionCard from "./VisitSessionCard";
import VisitHistoryCard from "./VisitHistoryCard";

export default function VisitTab({ store }: { store: FieldStore }) {
  const session = store.session;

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
    if (session && session.status === "completed" && !rows.some((r) => r.id === session.id)) {
      rows.unshift(session);
    }
    return rows.map((s) => ({
      id: s.id,
      status: s.status === "completed" ? "approved" : s.status,
      day: String(s.checkinAt || s.createdAt || "").slice(0, 10),
      clientName: s.clientName,
      checkinAt: s.checkinAt,
      checkoutAt: s.checkoutAt,
    }));
  }, [store.history, session]);

  const visitPending = Boolean(session?.visitId) && (session?.visitSync === "pending" || !store.online);

  return (
    <div className="stack gap-16">
      {!session && <CheckInCard store={store} />}
      {session && <VisitSessionCard store={store} session={session} />}

      {session?.status === "active" && !session.visitId && (
        <VisitForm key={session.id} store={store} session={session} />
      )}

      {session?.status === "active" && session.visitId && (
        <Notice tone={visitPending ? "info" : "success"}>
          <strong>{visitPending ? "Visit saved on this phone." : "Visit filed — pending review."}</strong>{" "}
          {visitPending
            ? "Check out below; the visit and check-out will sync in order when the network returns."
            : "Check out below to close this client visit."}
        </Notice>
      )}

      {session?.status === "active" && session.visitId && (
        <div className="row wrap" style={{ justifyContent: "center" }}>
          <Badge tone={visitPending ? "warning" : "success"}>
            {visitPending ? "Visit · waiting to sync" : "Visit · filed for review"}
          </Badge>
          {!store.online && <Badge tone="warning">Offline</Badge>}
        </div>
      )}

      {session?.status === "completed" && (
        <Notice tone={session.checkoutSync === "pending" ? "info" : "success"}>
          {session.checkoutSync === "pending"
            ? "Checked out on this phone. Check-out will sync automatically when the network returns."
            : "Checked out — this client visit is closed."}
        </Notice>
      )}

      <VisitHistoryCard history={history} />
    </div>
  );
}
