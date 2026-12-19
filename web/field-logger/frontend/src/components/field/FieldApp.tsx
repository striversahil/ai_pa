// FieldApp — the field staffer's phone. Pair once, then log visits against
// the posted city. The token lives in this browser only; the offline store
// keeps clients, schemas, the active visit and queued writes on the device.
import { useState } from "react";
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
import LiveVisitTools from "./LiveVisitTools";

export default function FieldApp() {
  const [device, setDevice] = useState<FieldStoredDevice | null>(() => readDevice());
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<"visit" | "expenses">("visit");
  const [refreshing, setRefreshing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [unpairing, setUnpairing] = useState(false);
  const store = useFieldStore(device);
  const me = store.me;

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
            : "No offline copy is saved yet. Connect once to load your posting and client list."}</p>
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
  const token = device.token;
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
              <small>{me.posting ? `${me.posting.city} · ${me.posting.region}` : "No posting yet"}</small>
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
          {me.posting
            ? "Check in at the mill, file the visit, then check out. Everything works offline and syncs when the network returns."
            : "Ask the Sales Controller to post this phone to a city. Visits and expenses unlock as soon as it is set."}
        </p>
      </section>

      <section className="posting-card">
        <div className="posting-head">
          <div>
            <p className="eyebrow">Posting · {formatDateLabel(me.today)}</p>
            <h2>{me.posting ? <>{me.posting.city}<em>.</em></> : "No city posting yet."}</h2>
          </div>
          <Badge tone={me.posting ? "teal" : "warning"}>{me.posting ? "Active" : "Awaiting"}</Badge>
        </div>
        {me.posting ? (
          <div className="posting-meta">
            <div><span><MapPin size={14} /> Region</span><strong>{me.posting.region}</strong><small>Set by the Sales Controller</small></div>
            <div><span><Building2 size={14} /> City</span><strong>{me.posting.city}</strong><small>Your customer book scope</small></div>
            <div><span><Layers size={14} /> Client types</span><strong>{clientTypes.length} available</strong><small>Drives the extra questions</small></div>
            <div><span><Smartphone size={14} /> Device</span><strong>{me.device.label || device.label || "This phone"}</strong><small>Paired · protected</small></div>
          </div>
        ) : (
          <div className="posting-warn">
            <TriangleAlert size={16} />
            <p><strong>Visits and expenses are locked.</strong> Ask the Sales Controller to post this phone to a region and city.</p>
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

      {me.posting ? (
        <div className="stack gap-16">
          {tab === "visit" && <LiveVisitTools token={token} />}
          {tab === "visit"
            ? <VisitTab store={store} />
            : <ExpenseTab token={token} today={me.today} />}
        </div>
      ) : (
        <Card className="form-card">
          <EmptyState
            icon={tab === "visit" ? <MapPin size={20} /> : <Wallet size={20} />}
            title={`${tab === "visit" ? "Visits" : "Expenses"} unlock with a posting`}
          >
            Once the Sales Controller posts this phone to a region and city, the {tab === "visit" ? "visit form" : "daily expense form"} opens here.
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
              <p className="muted">{me.member.name}{me.posting ? ` · ${me.posting.city}` : ""}</p>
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
