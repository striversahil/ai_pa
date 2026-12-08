import { useState } from "react";
import {
  ArrowRight, CalendarDays, ChevronRight, Clock3, Fingerprint, LogOut, MapPin, QrCode, RefreshCw, ScanLine, ShieldCheck, Smartphone,
} from "lucide-react";
import { api, ApiError } from "../../lib/api";
import { formatDateLabel, formatDuration, formatLongDate, formatTime, greeting, relativeTime, statusMeta } from "../../lib/format";
import type { MeResponse } from "../../lib/types";
import { Avatar, Badge, Button, Card, EmptyState, Logo, Modal, Notice } from "../UI";
import PunchSheet from "./PunchSheet";

export default function EmployeeHome({
  me, token, refreshing, onRefresh, onUnpair, onUnauthorized,
}: {
  me: MeResponse;
  token: string;
  refreshing: boolean;
  onRefresh: () => void;
  onUnpair: () => void;
  onUnauthorized: () => void;
}) {
  const [punchOpen, setPunchOpen] = useState(false);
  const [deviceOpen, setDeviceOpen] = useState(false);
  const [unpairing, setUnpairing] = useState(false);
  const [unpairError, setUnpairError] = useState("");
  const [allowLocalRemoval, setAllowLocalRemoval] = useState(false);
  const today = me.todayAttendance;
  const openDay = me.openDay;
  const completed = Boolean(today?.inTime && today?.outTime);
  const actionLabel = me.nextKind === "out" ? "Check out" : "Check in";
  const dayLabel = me.nextKind === "out" && openDay && openDay.date !== me.today ? `Open since ${formatDateLabel(openDay.date)}` : "Today";

  async function unpair() {
    setUnpairing(true);
    setUnpairError("");
    try {
      await api.unpair(token);
      onUnpair();
    } catch (err) {
      setAllowLocalRemoval(true);
      setUnpairError(err instanceof ApiError ? err.message : "Could not reach the server. You can still remove this device from this browser.");
    } finally {
      setUnpairing(false);
    }
  }

  return (
    <main className="employee-page">
      <header className="employee-top">
        <Logo subtitle="Employee" />
        <div className="employee-top-actions">
          <div className="employee-identity">
            <Avatar name={me.employee.name} />
            <div><strong>{me.employee.name}</strong><small>{me.employee.employeeCode || me.employee.department || "Employee"}</small></div>
          </div>
          <button className="icon-btn" onClick={() => setDeviceOpen(true)} aria-label="Paired device settings"><Smartphone size={17} /></button>
          <button className="icon-btn" onClick={onRefresh} aria-label="Refresh attendance" disabled={refreshing}><RefreshCw className={refreshing ? "spin" : ""} size={16} /></button>
        </div>
      </header>

      <div className="employee-content">
        <section className="employee-hero">
          <p className="eyebrow">{greeting()} · {formatLongDate(me.today)}</p>
          <h1>Hello, <em>{me.employee.name.split(" ")[0]}.</em></h1>
          <p className="employee-sub">Two quick checks and the day is recorded. Stand inside the office, scan the QR, and keep your location precise.</p>
        </section>

        <div className="employee-grid">
          <div className="employee-primary stack gap-16">
            <Card className="today-card">
              <div className="today-glow" aria-hidden="true" />
              <div className="today-head">
                <div>
                  <p className="eyebrow">Today · {formatDateLabel(me.today)}</p>
                  <h2>{completed ? "The day is complete." : openDay && openDay.date !== me.today ? "An earlier check-in is still open." : me.canPunch ? "Ready when you are." : "Waiting for the office setup."}</h2>
                </div>
                <Badge tone={completed ? "success" : openDay ? "warning" : me.canPunch ? "teal" : "muted"}>
                  {completed ? "Checked out" : openDay ? "Open shift" : me.canPunch ? "Ready" : "Setup pending"}
                </Badge>
              </div>
              <div className="today-body">
                <div className="today-action-wrap">
                  <button
                    className={`action-orb ${me.nextKind === "out" ? "out" : ""}`}
                    onClick={() => setPunchOpen(true)}
                    disabled={!me.canPunch || refreshing}
                    aria-label={actionLabel}
                  >
                    <span className="orb-icon">{me.nextKind === "out" ? <Fingerprint size={32} /> : <ScanLine size={32} />}</span>
                    <span className="orb-label">{me.canPunch ? actionLabel : "Locked"}</span>
                    {me.canPunch && <span className="orb-arrow"><ArrowRight size={14} /></span>}
                  </button>
                  <p className="today-action-hint">
                    {completed ? `Done for ${formatDateLabel(me.today)}` : me.canPunch ? `${dayLabel} · office QR + location` : me.blocked === "no_site" ? "HR needs to save the office location" : "HR needs to generate the office QR"}
                  </p>
                </div>
                <div className="today-meta">
                  <div><span><Clock3 size={14} /> Shift</span><strong>{formatTime(me.employee.shiftStart)} – {formatTime(me.employee.shiftEnd)}</strong></div>
                  <div><span><MapPin size={14} /> Office</span><strong>{me.site ? me.site.name : "Not configured"}</strong>{me.site && <small>{me.site.radiusM} m radius · {me.site.maxAccuracyM} m accuracy</small>}</div>
                  <div><span><QrCode size={14} /> Office QR</span><strong>{me.qrActive ? "Active" : "Paused"}</strong><small>{me.qrActive ? "Scan at the entrance" : "Ask HR to refresh it"}</small></div>
                  <div><span><Smartphone size={14} /> Device</span><strong>{me.device.label || "This device"}</strong><small>Paired · protected</small></div>
                </div>
              </div>
              {openDay && openDay.date !== me.today && (
                <div className="open-day-banner">
                  <Clock3 size={16} />
                  <p><strong>Your {formatDateLabel(openDay.date)} check-in is still open.</strong> Check out now to close that day before starting a new one.</p>
                </div>
              )}
              {!me.canPunch && !completed && (
                <div className="today-blocked">
                  <ShieldCheck size={16} />
                  <p>{me.blocked === "no_site" ? "HR has not set the office location yet. This page will unlock as soon as it is saved." : "HR has paused the office QR. Ask them to generate a fresh code from the attendance panel."}</p>
                </div>
              )}
            </Card>

            <Card className="day-summary">
              <div className="section-head">
                <div><p className="eyebrow">Daily record</p><h3>Today at a glance</h3></div>
                {today && <Badge tone={statusMeta(today.status).tone}>{statusMeta(today.status).label}</Badge>}
              </div>
              <div className="time-grid">
                <div className="time-block"><span>Check in</span><strong>{formatTime(today?.inTime)}</strong><small>{today?.inTime ? "Recorded by QR + location" : "Not yet recorded"}</small></div>
                <div className="time-block"><span>Check out</span><strong>{formatTime(today?.outTime)}</strong><small>{today?.outTime ? "Recorded by QR + location" : "Still open"}</small></div>
                <div className="time-block duration"><span>Worked</span><strong>{formatDuration(today?.workedMinutes ?? 0)}</strong><small>{today?.updatedBy === "hr" ? "Adjusted by HR" : "Live from the server"}</small></div>
              </div>
              {today?.notes && <Notice tone="info"><strong>HR note:</strong> {today.notes}</Notice>}
              {!today && <p className="day-summary-empty">No punches yet. Your first check-in starts the day.</p>}
            </Card>

            <Card className="history-card">
              <div className="section-head">
                <div><p className="eyebrow">Your record</p><h3>Recent activity</h3></div>
                <span className="muted small">Last {Math.min(10, me.history.filter((day) => day.date !== me.today).length)} days</span>
              </div>
              {me.history.filter((day) => day.date !== me.today).length === 0 ? (
                <EmptyState icon={<CalendarDays size={20} />} title="No earlier days yet">Your verified attendance history will appear here after your first check-in.</EmptyState>
              ) : (
                <div className="history-list">
                  {me.history.filter((day) => day.date !== me.today).slice(0, 10).map((day) => (
                    <div className="history-row" key={day.id}>
                      <div className="history-date"><strong>{formatDateLabel(day.date)}</strong><small>{day.punches.length} punch{day.punches.length === 1 ? "" : "es"}</small></div>
                      <div className="history-times"><span>{formatTime(day.inTime)}</span><ChevronRight size={13} /><span>{formatTime(day.outTime)}</span></div>
                      <div className="history-duration">{formatDuration(day.workedMinutes)}</div>
                      <Badge tone={statusMeta(day.status).tone}>{statusMeta(day.status).label}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <aside className="employee-side stack gap-16">
            <Card className="guard-card">
              <div className="guard-icon"><ShieldCheck size={20} /></div>
              <p className="eyebrow">Two-factor presence</p>
              <h3>The office QR and your live location must agree.</h3>
              <p>A QR scan alone is not enough, and neither is being nearby. The server checks the active code, your paired device, and a fresh high-accuracy fix before it writes a punch.</p>
              <div className="guard-list">
                <span><ScanLine size={14} /> Active office QR</span>
                <span><MapPin size={14} /> Inside the geofence</span>
                <span><CrosshairIcon /> {me.site ? `Accuracy ≤ ${me.site.maxAccuracyM} m` : "Accuracy check"}</span>
                <span><Smartphone size={14} /> Known paired device</span>
              </div>
            </Card>
            <Card className="device-mini">
              <div className="row-between">
                <div className="row"><span className="device-mini-icon"><Smartphone size={18} /></span><div><strong>{me.device.label || "This device"}</strong><small className="muted">Paired {relativeTime(me.device.pairedAt)}</small></div></div>
                <button className="icon-btn" onClick={() => setDeviceOpen(true)} aria-label="Manage paired device"><ChevronRight size={16} /></button>
              </div>
              <p>Your pairing token is stored in this browser only. HR can revoke it, and you can remove it any time.</p>
            </Card>
            <div className="side-note"><span className="pulse-dot" /> Location is checked only during a punch, never in the background.</div>
          </aside>
        </div>
      </div>

      <footer className="employee-foot">
        <span><ShieldCheck size={13} /> Secured by device pairing and server-side validation</span>
        <button className="text-link" onClick={() => setDeviceOpen(true)}><LogOut size={13} /> Device settings</button>
      </footer>

      <PunchSheet
        open={punchOpen}
        me={me}
        token={token}
        onClose={() => setPunchOpen(false)}
        onSuccess={onRefresh}
        onUnauthorized={onUnauthorized}
      />

      <Modal
        open={deviceOpen}
        onClose={() => { setDeviceOpen(false); setUnpairError(""); setAllowLocalRemoval(false); }}
        title="Paired device"
        subtitle="This browser is the employee sign-in factor."
      >
        <div className="device-modal stack gap-16">
          <div className="device-card">
            <div className="device-card-icon"><Smartphone size={22} /></div>
            <div><strong>{me.device.label || "This device"}</strong><p className="muted">{me.employee.name} · {me.employee.employeeCode || "Employee"}</p><small className="muted">Paired {relativeTime(me.device.pairedAt)}</small></div>
          </div>
          <Notice tone="info"><ShieldCheck size={15} /> The raw pairing token is stored in this browser’s local storage. The server keeps only a hash. Do not share this browser with anyone else.</Notice>
          {unpairError && <Notice tone="error">{unpairError}</Notice>}
          <div className="device-actions">
            <Button variant="danger" loading={unpairing} icon={<LogOut size={16} />} onClick={() => void unpair()}>Unpair this device</Button>
            {allowLocalRemoval && <Button variant="secondary" onClick={onUnpair}>Remove from this browser only</Button>}
          </div>
          <p className="device-fineprint">Unpairing stops this browser from punching immediately. If you are switching phones, ask HR for a fresh six-digit pairing code.</p>
        </div>
      </Modal>
    </main>
  );
}

function CrosshairIcon() {
  return <span className="crosshair-glyph" aria-hidden="true" />;
}
