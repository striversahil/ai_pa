// FieldApp — the field staffer's phone. Pair once, then log visits against
// the posted city. The token lives in this browser only.
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle, Building2, Layers, LogOut, MapPin, RefreshCw, ShieldCheck,
  Smartphone, TriangleAlert, Wallet,
} from "lucide-react";
import { clearDevice, readDevice, saveDevice, type FieldStoredDevice } from "../../lib/storage";
import { fetchMe, unpairDevice, type FieldMe } from "../../lib/api";
import { formatDateLabel, greeting, relativeTime } from "../../lib/format";
import { Avatar, Badge, Button, Card, EmptyState, Logo, Modal, Notice, Spinner } from "../UI";
import PairScreen from "./PairScreen";
import VisitTab from "./VisitTab";
import ExpenseTab from "./ExpenseTab";

export default function FieldApp() {
  const [device, setDevice] = useState<FieldStoredDevice | null>(() => readDevice());
  const [me, setMe] = useState<FieldMe | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<"visit" | "expenses">("visit");
  const [refreshing, setRefreshing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [unpairing, setUnpairing] = useState(false);

  const load = useCallback(async (token: string, initial = false) => {
    if (initial) setMe(null);
    setRefreshing(true);
    setError(null);
    try {
      setMe(await fetchMe(token));
    } catch (e: any) {
      const message = String(e?.message ?? "");
      if (/Pair this phone again/i.test(message)) {
        clearDevice();
        setDevice(null);
        setMe(null);
        setNotice("This phone was unpaired or revoked. Ask the Sales Dashboard for a fresh code.");
        return;
      }
      setError(message || "Could not reach the server");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!device?.token) return;
    void load(device.token, true);
  }, [device?.token, load]);

  const forget = () => {
    clearDevice();
    setDevice(null);
    setMe(null);
    setError(null);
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

  if (!me && !error) {
    return (
      <main className="center-screen">
        <Logo />
        <div className="center-card"><Spinner label="Verifying this phone…" /><p>Checking your pairing and loading your posting.</p></div>
      </main>
    );
  }

  if (!me) {
    return (
      <main className="center-screen">
        <Logo />
        <div className="center-card">
          <div className="center-icon"><AlertCircle size={24} /></div>
          <h1>We could not load your field log</h1>
          <p>{error || "The field logger server did not respond."}</p>
          <div className="row wrap" style={{ justifyContent: "center" }}>
            <Button icon={<RefreshCw size={16} />} onClick={() => void load(device.token, true)}>Try again</Button>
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

  async function unpair() {
    setUnpairing(true);
    try {
      await unpairDevice(token);
    } catch {
      // The token is local; clearing it still removes this phone from the field.
    }
    clearDevice();
    setDevice(null);
    setMe(null);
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
          <button className="icon-btn" onClick={() => void load(token)} disabled={refreshing} aria-label="Refresh field log">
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
            ? "Your posted city decides the customer book. File the visit before you leave the mill."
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

      {me.posting ? (
        tab === "visit"
          ? <VisitTab token={token} me={me} onSubmitted={() => void load(token)} />
          : <ExpenseTab token={token} today={me.today} />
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

      {error && (
        <div className="app-toast" role="status">
          <span>{error}</span>
          <button onClick={() => setError(null)}>Dismiss</button>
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
          <p className="device-fineprint">Unpairing clears the token from this phone immediately. You will need a fresh six-digit code from the Sales Controller to use it again.</p>
        </div>
      </Modal>
    </main>
  );
}
