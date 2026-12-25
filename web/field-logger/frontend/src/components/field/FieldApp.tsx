// FieldApp — the field staffer's phone. Pair once, then log visits against
// the auto-detected district. The token lives in this browser only; the offline store
// keeps clients, schemas, the active visit and queued writes on the device.
import { useEffect, useState } from "react";
import {
  AlertCircle, Building2, CloudOff, Layers, LogOut, MapPin, RefreshCw, ShieldCheck,
  Smartphone, TriangleAlert, Wallet,
} from "lucide-react";
import { clearDevice, readDevice, saveDevice, type FieldStoredDevice } from "../../lib/storage";
import { unpairDevice } from "../../lib/api";
import { useFieldStore } from "../../hooks/useFieldStore";
import { formatDateLabel, greeting, relativeTime } from "../../lib/format";
import { Avatar, Badge, Button, Card, EmptyState, Logo, Modal, Notice, Spinner } from "../UI";
import PairScreen from "./PairScreen";
import VisitTab from "./VisitTab";
import ExpenseTab from "./ExpenseTab";

export default function FieldApp() {
  const [device, setDevice] = useState<FieldStoredDevice | null>(() => readDevice());
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<"visit" | "expenses">("visit");
  const [refreshing, setRefreshing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [unpairing, setUnpairing] = useState(false);
  const store = useFieldStore(device);
  const me = store.me;
  const token = device?.token ?? "";
  const updateLocation = store.updateLocation;

  // Foreground location while the app is open: detects the current district
  // and shares the live pin with the Sales Dashboard (no on-demand route UI).
  useEffect(() => {
    if (!token || typeof navigator === "undefined" || !navigator.geolocation) return;
    let lastSentAt = 0;
    let lastFix: { lat: number; lon: number } | null = null;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude);
        const lon = Number(pos.coords.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
        const moved = !lastFix
          || Math.abs(lastFix.lat - lat) * 111000 > 100
          || Math.abs(lastFix.lon - lon) * 111000 * Math.cos((lat * Math.PI) / 180) > 100;
        if (!moved || Date.now() - lastSentAt <= 30000) return;
        lastSentAt = Date.now();
        lastFix = { lat, lon };
        void updateLocation({
          lat, lon, accuracy: Number(pos.coords.accuracy || 0),
          capturedAt: new Date(pos.timestamp || Date.now()).toISOString(),
        });
      },
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [token, updateLocation]);

  const refresh = async () => {
    setRefreshing(true);
    try { await store.refreshBootstrap(); }
    catch { /* offline keeps cached state */ }
    finally { setRefreshing(false); }
  };

  const forget = () => {
    void store.clearLocal();
    clearDevice();
    setDevice(null);
    setNotice("");
  };

  if (!device) {
    return (
      <PairScreen
        notice={notice || undefined}
        onPaired={(next) => { saveDevice(next); setNotice(""); setDevice(next); }}
      />
    );
  }

  if (!store.ready || (!me && !store.authBlocked)) {
    return (
      <main className="center-screen">
        <Logo />
        <div className="center-card"><Spinner label="Loading your field log…" /><p>Checking this phone and its offline data.</p></div>
      </main>
    );
  }

  if (!me) {
    return (
      <main className="center-screen">
        <Logo />
        <div className="center-card">
          <div className="center-icon"><AlertCircle size={24} /></div>
          <h1>{store.authBlocked ? "This phone needs pairing again" : "We could not load your field log"}</h1>
          <p>{store.authBlocked
            ? "This phone was unpaired or revoked. Ask the Sales Controller for a fresh code. Queued offline items stay on this device."
            : "No offline copy is saved yet. Connect once to load your region, district and client list."}</p>
          <div className="row wrap" style={{ justifyContent: "center" }}>
            <Button icon={<RefreshCw size={16} />} onClick={() => void refresh()}>Try again</Button>
            <Button variant="ghost" onClick={forget}>Use another phone</Button>
          </div>
          <small><ShieldCheck size={13} /> Your device token stays in this browser until you remove it.</small>
        </div>
      </main>
    );
  }

  const firstName = me.member.name.split(" ")[0] || "there";
  const clientTypes = me.clientTypes ?? [];
  const hasRegion = (me.regions?.length ?? 0) > 0 || !!me.posting;
  const currentDistrict = store.location?.district || me.posting?.city || "";
  const currentRegion = store.location?.region || me.regions?.[0] || me.posting?.region || "";
  const pendingCount = store.queue.length;
  const syncingFailed = !!store.syncError;
  const bannerTone = !store.online ? "offline" : syncingFailed ? "error" : "";

  async function unpair() {
    setUnpairing(true);
    try { await unpairDevice(token); } catch { /* local token is still removed */ }
    await store.clearLocal();
    clearDevice();
    setDevice(null);
    setSettingsOpen(false);
    setUnpairing(false);
    setNotice("This phone was unpaired. Ask the Sales Controller for a fresh code.");
  }

  return (
    <main className="field-page">
      <header className="field-top">
        <Logo />
        <div className="field-top-actions">
          <div className="field-identity">
            <Avatar name={me.member.name} />
            <div>
              <strong>{me.member.name}</strong>
              <small>{currentDistrict ? `${currentDistrict}${currentRegion ? ` · ${currentRegion}` : ""}` : "Detecting district…"}</small>
            </div>
          </div>
          <button className="icon-btn" onClick={() => void refresh()} disabled={refreshing} aria-label="Refresh field log">
            <RefreshCw className={refreshing ? "spin" : ""} size={16} />
          </button>
          <button className="icon-btn" onClick={() => setSettingsOpen(true)} aria-label="Paired device settings">
            <Smartphone size={17} />
          </button>
        </div>
      </header>

      <section className="field-hero">
        <p className="eyebrow">{greeting()} · {formatDateLabel(me.today)}</p>
        <h1>Hello, <em>{firstName}.</em></h1>
        <p className="field-sub">
          {hasRegion
            ? "Check in at the mill, file the visit, then check out. Your district is detected from location and everything works offline, syncing when the network returns."
            : "Ask the Sales Controller to seat you on a region. Visits and expenses unlock as soon as it is set."}
        </p>
      </section>

      <section className="posting-card">
        <div className="posting-head">
          <div>
            <p className="eyebrow">Today · {formatDateLabel(me.today)}</p>
            <h2>{currentDistrict ? <>{currentDistrict}<em>.</em></> : "Detecting your district…"}</h2>
          </div>
          <Badge tone={hasRegion ? "teal" : "warning"}>{hasRegion ? "Active" : "Awaiting"}</Badge>
        </div>
        {hasRegion ? (
          <div className="posting-meta">
            <div><span><MapPin size={14} /> Region</span><strong>{currentRegion || "—"}</strong><small>From your Sales seat</small></div>
            <div><span><Building2 size={14} /> District</span><strong>{currentDistrict || "Detecting…"}</strong><small>Auto-detected from GPS</small></div>
            <div><span><Layers size={14} /> Area</span><strong>{store.location?.area || store.location?.state || "—"}</strong><small>{store.location?.updatedAt ? `Updated ${relativeTime(store.location.updatedAt)}` : "Location not shared yet"}</small></div>
            <div><span><Smartphone size={14} /> Client types</span><strong>{clientTypes.length} available</strong><small>Drives the extra questions</small></div>
          </div>
        ) : (
          <div className="posting-warn">
            <TriangleAlert size={16} />
            <p><strong>Visits and expenses are locked.</strong> Ask the Sales Controller to seat you on a region.</p>
          </div>
        )}
      </section>

      <nav className="field-nav" aria-label="Field log sections">
        <div className="field-switch">
          <button type="button" className={tab === "visit" ? "active" : ""} onClick={() => setTab("visit")}>
            <MapPin size={15} /> Client visit
          </button>
          <button type="button" className={tab === "expenses" ? "active" : ""} onClick={() => setTab("expenses")}>
            <Wallet size={15} /> Expense
          </button>
        </div>
      </nav>

      <div className={`sync-banner ${bannerTone}`.trim()} role="status">
        <div>
          <strong>
            {!store.online ? <><CloudOff size={13} style={{ verticalAlign: "-2px" }} /> Offline — saving on this phone</>
              : syncingFailed ? "Sync needs attention"
                : store.syncing ? "Syncing…" : pendingCount ? `${pendingCount} item${pendingCount === 1 ? "" : "s"} waiting to sync` : "Synced"}
          </strong>
          <small>
            {store.syncError ? store.syncError
              : pendingCount ? "Check-in, visit and check-out replay in order."
                : store.lastSyncAt ? `Last sync ${relativeTime(store.lastSyncAt)}` : "All saved visits are on the server."}
          </small>
        </div>
        {(store.syncError || pendingCount > 0) && store.online && (
          <Button size="sm" variant="secondary" loading={store.syncing} onClick={() => void store.retrySync()}>Retry</Button>
        )}
      </div>

      {hasRegion ? (
        <div className="stack gap-16">
          {tab === "visit"
            ? <VisitTab store={store} />
            : <ExpenseTab token={token} today={me.today} />}
        </div>
      ) : (
        <Card className="form-card">
          <EmptyState
            icon={tab === "visit" ? <MapPin size={20} /> : <Wallet size={20} />}
            title={`${tab === "visit" ? "Visits" : "Expenses"} unlock with a region`}
          >
            Once the Sales Controller seats you on a region, the {tab === "visit" ? "visit form" : "daily expense form"} opens here.
          </EmptyState>
        </Card>
      )}

      <footer className="field-foot">
        <span><ShieldCheck size={13} /> Paired device · server-validated</span>
        <button className="text-link" onClick={() => setSettingsOpen(true)}><Smartphone size={13} /> Device settings</button>
      </footer>

      {notice && (
        <div className="app-toast" role="status">
          <span>{notice}</span>
          <button onClick={() => setNotice("")}>Dismiss</button>
        </div>
      )}

      <Modal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Paired device"
        subtitle="This browser is the field sign-in factor."
      >
        <div className="stack gap-16">
          <div className="device-card">
            <div className="device-card-icon"><Smartphone size={22} /></div>
            <div>
              <strong>{me.device.label || device.label || "This phone"}</strong>
              <p className="muted">{me.member.name}{currentDistrict ? ` · ${currentDistrict}` : ""}</p>
              <small className="muted">Paired {relativeTime(device.pairedAt)}</small>
            </div>
          </div>
          <Notice tone="info">The raw pairing token is stored in this browser. The server keeps only a hash. Do not share this browser with anyone else.</Notice>
          <div className="device-actions">
            <Button variant="danger" loading={unpairing} icon={<LogOut size={16} />} onClick={() => void unpair()}>Unpair this phone</Button>
          </div>
          <p className="device-fineprint">Unpairing clears the token and offline data from this phone immediately. You will need a fresh six-digit code from the Sales Controller to use it again.</p>
        </div>
      </Modal>
    </main>
  );
}
