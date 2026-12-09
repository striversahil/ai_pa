import { useCallback, useState } from "react";
import {
  CalendarCheck, LogOut, QrCode, RefreshCw, RadioTower, Smartphone, Users,
} from "lucide-react";
import { api, ApiError } from "../../lib/api";
import { formatLongDate, todayIst } from "../../lib/format";
import { clearHrSession, loadHrSession, saveHrSession, type StoredHrSession } from "../../lib/storage";
import { Button, Logo } from "../UI";
import HrLogin from "./HrLogin";
import AttendanceTab from "./AttendanceTab";
import EmployeesTab from "./EmployeesTab";
import DevicesTab from "./DevicesTab";
import QueueTab from "./QueueTab";
import QrModal from "./QrModal";

const TABS = [
  { key: "attendance", label: "Attendance", icon: CalendarCheck, title: "Daily attendance", subtitle: "Who checked in today, and how the day was captured." },
  { key: "employees", label: "Employees", icon: Users, title: "Employee register", subtitle: "Add people, set their shift and pair their phone." },
  { key: "devices", label: "Devices", icon: Smartphone, title: "Paired devices", subtitle: "Every phone allowed to mark attendance." },
  { key: "queue", label: "Queue", icon: RadioTower, title: "CRM queue", subtitle: "Attendance events delivered to the crm queue." },
] as const;

type TabKey = (typeof TABS)[number]["key"];

export default function HrApp() {
  const [session, setSession] = useState<StoredHrSession | null>(() => loadHrSession());
  const [tab, setTab] = useState<TabKey>("attendance");
  const [reloadKey, setReloadKey] = useState(0);
  const [qrOpen, setQrOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const handleFailure = useCallback((failure: unknown) => {
    if (failure instanceof ApiError && failure.status === 401) {
      clearHrSession();
      setSession(null);
      return true;
    }
    return false;
  }, []);

  function signIn(token: string, expiresAt: string) {
    const next = { token, expiresAt };
    saveHrSession(next);
    setSession(next);
    setReloadKey((value) => value + 1);
  }

  async function signOut() {
    if (!session) return;
    setSigningOut(true);
    try { await api.hrLogout(session.token); } catch { /* session is local anyway */ }
    clearHrSession();
    setSession(null);
    setSigningOut(false);
  }

  if (!session) return <HrLogin onSuccess={signIn} />;

  const active = TABS.find((entry) => entry.key === tab) ?? TABS[0];
  const shared = { token: session.token, reloadKey, onUnauthorized: handleFailure };

  return (
    <div className="hr-shell">
      <aside className="hr-sidebar">
        <div className="hr-sidebar-brand"><Logo light subtitle="HR console" /></div>
        <nav className="hr-nav" aria-label="Sections">
          {TABS.map((entry) => {
            const Icon = entry.icon;
            return (
              <button
                key={entry.key}
                className={`hr-nav-item ${entry.key === tab ? "is-active" : ""}`}
                onClick={() => setTab(entry.key)}
              >
                <Icon size={18} />
                <span>{entry.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="hr-sidebar-foot">
          <p>Only paired phones inside the geofence can mark attendance.</p>
          <button className="hr-sidebar-qr" onClick={() => setQrOpen(true)}>
            <QrCode size={16} />
            <span>Office QR &amp; location</span>
          </button>
        </div>
      </aside>

      <div className="hr-main">
        <header className="hr-topbar">
          <div className="hr-topbar-title">
            <p className="eyebrow">{formatLongDate(todayIst())}</p>
            <h1>{active.title}</h1>
            <p className="muted">{active.subtitle}</p>
          </div>
          <div className="hr-actions">
            <Button variant="secondary" size="sm" icon={<QrCode size={15} />} onClick={() => setQrOpen(true)}>
              Office QR
            </Button>
            <Button variant="secondary" size="sm" icon={<RefreshCw size={15} />} onClick={() => setReloadKey((value) => value + 1)}>
              Refresh
            </Button>
            <Button variant="ghost" size="sm" icon={<LogOut size={15} />} loading={signingOut} onClick={signOut}>
              Sign out
            </Button>
          </div>
        </header>

        <main className="hr-content">
          {tab === "attendance" && <AttendanceTab {...shared} onOpenSite={() => setQrOpen(true)} />}
          {tab === "employees" && <EmployeesTab {...shared} />}
          {tab === "devices" && <DevicesTab {...shared} />}
          {tab === "queue" && <QueueTab {...shared} />}
        </main>

        <nav className="hr-mobile-nav" aria-label="Sections">
          {TABS.map((entry) => {
            const Icon = entry.icon;
            return (
              <button
                key={entry.key}
                className={`hr-mobile-nav-item ${entry.key === tab ? "is-active" : ""}`}
                onClick={() => setTab(entry.key)}
              >
                <Icon size={19} />
                <span>{entry.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <QrModal
        open={qrOpen}
        token={session.token}
        onClose={() => setQrOpen(false)}
        onChanged={() => setReloadKey((value) => value + 1)}
        onUnauthorized={handleFailure}
      />
    </div>
  );
}
