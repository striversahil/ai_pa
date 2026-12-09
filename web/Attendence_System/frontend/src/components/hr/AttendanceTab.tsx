import { useState } from "react";
import {
  CalendarDays, ChevronLeft, ChevronRight, CircleCheck, Clock, MapPin, Pencil, QrCode, Smartphone, TriangleAlert, UserRound,
} from "lucide-react";
import { api } from "../../lib/api";
import { formatDateLabel, formatDuration, formatTime, relativeTime, statusMeta, todayIst } from "../../lib/format";
import { useAsync } from "../../lib/useAsync";
import type { AttendanceStatus, HrAttendanceRow } from "../../lib/types";
import { Badge, Button, Field, Modal, Notice, Spinner } from "../UI";

interface Props {
  token: string;
  reloadKey: number;
  onUnauthorized: (failure: unknown) => boolean;
  onOpenSite: () => void;
}

interface Draft {
  employeeId: string;
  name: string;
  shiftStart: string;
  inTime: string;
  outTime: string;
  status: AttendanceStatus;
  notes: string;
}

const STATUS_OPTIONS: Array<{ value: AttendanceStatus; label: string }> = [
  { value: "present", label: "Present" },
  { value: "late", label: "Late" },
  { value: "absent", label: "Absent" },
  { value: "half_day", label: "Half day" },
  { value: "leave", label: "Leave" },
];

function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function suggestStatus(inTime: string, shiftStart: string): AttendanceStatus {
  if (!inTime) return "absent";
  const [hour, minute] = inTime.split(":").map(Number);
  const [shiftHour, shiftMinute] = shiftStart.split(":").map(Number);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return "present";
  const late = hour * 60 + minute - (shiftHour * 60 + shiftMinute);
  return late > 10 ? "late" : "present";
}

function draftFrom(row: HrAttendanceRow): Draft {
  return {
    employeeId: row.employee.id,
    name: row.employee.name,
    shiftStart: row.employee.shiftStart,
    inTime: row.attendance?.inTime ?? "",
    outTime: row.attendance?.outTime ?? "",
    status: (row.attendance?.status as AttendanceStatus) ?? "absent",
    notes: row.attendance?.notes ?? "",
  };
}

export default function AttendanceTab({ token, reloadKey, onUnauthorized, onOpenSite }: Props) {
  const [date, setDate] = useState(todayIst());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");

  const state = useAsync(
    () => api.getAttendance(token, date),
    [token, reloadKey, date],
    onUnauthorized,
  );
  const data = state.data;

  async function save() {
    if (!draft) return;
    setSaving(true);
    setSaveError("");
    try {
      const result = await api.saveAttendance(token, date, [{
        employeeId: draft.employeeId,
        inTime: draft.inTime || null,
        outTime: draft.outTime || null,
        status: draft.status,
        notes: draft.notes,
      }]);
      setNotice(result.updated > 0 ? `Attendance saved for ${draft.name}.` : "Nothing changed on this record.");
      setDraft(null);
      state.reload();
    } catch (failure) {
      if (!onUnauthorized(failure)) setSaveError(failure instanceof Error ? failure.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  const summary = data?.summary;
  const isToday = date === todayIst();

  return (
    <div className="hr-tab">
      <div className="hr-toolbar">
        <div className="hr-date-nav">
          <button className="icon-btn" aria-label="Previous day" onClick={() => setDate(shiftDate(date, -1))}><ChevronLeft size={18} /></button>
          <label className="hr-date-field">
            <CalendarDays size={16} />
            <input type="date" value={date} max={todayIst()} onChange={(event) => setDate(event.target.value || todayIst())} />
            <span>{formatDateLabel(date)}</span>
          </label>
          <button className="icon-btn" aria-label="Next day" disabled={isToday} onClick={() => setDate(shiftDate(date, 1))}><ChevronRight size={18} /></button>
          {!isToday && <Button variant="ghost" size="sm" onClick={() => setDate(todayIst())}>Today</Button>}
        </div>
        <div className="hr-toolbar-meta">
          {data && <span className="muted">{data.rows.length} active employees</span>}
        </div>
      </div>

      {notice && <Notice tone="success">{notice}</Notice>}
      {state.error && <Notice tone="error">{state.error}</Notice>}

      <div className="hr-kpis">
        <article className="hr-kpi"><span className="hr-kpi-icon is-green"><CircleCheck size={18} /></span><div><strong>{summary ? summary.present : "—"}</strong><span>Checked in</span></div></article>
        <article className="hr-kpi"><span className="hr-kpi-icon is-amber"><Clock size={18} /></span><div><strong>{summary ? summary.late : "—"}</strong><span>Late arrivals</span></div></article>
        <article className="hr-kpi"><span className="hr-kpi-icon is-red"><UserRound size={18} /></span><div><strong>{summary ? summary.unmarked : "—"}</strong><span>Not marked</span></div></article>
        <article className="hr-kpi"><span className="hr-kpi-icon is-blue"><Smartphone size={18} /></span><div><strong>{summary ? summary.pairedDevices : "—"}</strong><span>Paired devices</span></div></article>
      </div>

      {data && (
        data.site ? (
          <div className="hr-site-strip">
            <span className="hr-site-pin"><MapPin size={18} /></span>
            <div>
              <strong>{data.site.name}</strong>
              <span>Fence {data.site.radiusM} m · GPS accuracy ≤ {data.site.maxAccuracyM} m</span>
            </div>
            <Badge tone={data.qrActive ? "success" : "warning"}>{data.qrActive ? "QR active" : "No QR"}</Badge>
            <Button variant="secondary" size="sm" icon={<QrCode size={15} />} onClick={onOpenSite}>Manage</Button>
          </div>
        ) : (
          <div className="hr-site-strip is-missing">
            <span className="hr-site-pin"><TriangleAlert size={18} /></span>
            <div><strong>Office location not set</strong><span>Nobody can mark attendance until the geofence and QR exist.</span></div>
            <Button variant="primary" size="sm" onClick={onOpenSite}>Set up office</Button>
          </div>
        )
      )}

      <div className="hr-panel">
        {state.loading && !data ? (
          <div className="hr-panel-loading"><Spinner label="Loading attendance" /></div>
        ) : data && data.rows.length === 0 ? (
          <div className="hr-panel-loading"><p className="muted">No active employees yet. Add people in the Employees tab.</p></div>
        ) : (
          <table className="hr-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>In</th>
                <th>Out</th>
                <th>Hours</th>
                <th>Status</th>
                <th>Device</th>
                <th><span className="sr-only">Edit</span></th>
              </tr>
            </thead>
            <tbody>
              {data?.rows.map((row) => {
                const meta = statusMeta(row.attendance?.status);
                return (
                  <tr key={row.employee.id}>
                    <td>
                      <div className="hr-person">
                        <span className="hr-person-name">{row.employee.name}</span>
                        <span className="hr-person-meta">{[row.employee.employeeCode, row.employee.department].filter(Boolean).join(" · ")}</span>
                      </div>
                    </td>
                    <td className="mono" data-label="Check in">{formatTime(row.attendance?.inTime)}</td>
                    <td className="mono" data-label="Check out">{formatTime(row.attendance?.outTime)}</td>
                    <td className="mono" data-label="Hours">{formatDuration(row.attendance?.workedMinutes ?? 0)}</td>
                    <td data-label="Status">{row.attendance ? <Badge tone={meta.tone}>{meta.label}</Badge> : <Badge tone="muted">Not marked</Badge>}</td>
                    <td data-label="Device">
                      <span className={row.activeDevices > 0 ? "hr-device-ok" : "hr-device-none"}>
                        <Smartphone size={14} />
                        {row.activeDevices > 0 ? `${row.activeDevices}` : "None"}
                      </span>
                      {row.deviceLastSeenAt && <span className="hr-device-seen">{relativeTime(row.deviceLastSeenAt)}</span>}
                    </td>
                    <td className="hr-cell-action">
                      <button className="icon-btn" aria-label={`Edit ${row.employee.name}`} onClick={() => { setNotice(""); setSaveError(""); setDraft(draftFrom(row)); }}>
                        <Pencil size={15} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <Modal
        open={Boolean(draft)}
        onClose={() => setDraft(null)}
        title={draft ? `Edit ${draft.name}` : "Edit attendance"}
        subtitle={formatDateLabel(date)}
        footer={(<>
          <Button variant="secondary" onClick={() => setDraft(null)} disabled={saving}>Cancel</Button>
          <Button onClick={save} loading={saving}>Save record</Button>
        </>)}
      >
        {draft && (
          <div className="hr-form-grid">
            {saveError && <div className="hr-form-span"><Notice tone="error">{saveError}</Notice></div>}
            <Field label="Check-in">
              <input
                className="input"
                type="time"
                value={draft.inTime}
                onChange={(event) => {
                  const inTime = event.target.value;
                  setDraft({ ...draft, inTime, status: suggestStatus(inTime, draft.shiftStart) });
                }}
              />
            </Field>
            <Field label="Check-out">
              <input className="input" type="time" value={draft.outTime} onChange={(event) => setDraft({ ...draft, outTime: event.target.value })} />
            </Field>
            <Field label="Status">
              <select className="select" value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as AttendanceStatus })}>
                {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </Field>
            <Field label="Shift">
              <div className="hr-readonly">{formatTime(draft.shiftStart)} start</div>
            </Field>
            <div className="hr-form-span">
              <Field label="Notes" hint="Visible to HR only. Included in the queue event.">
                <textarea className="textarea" value={draft.notes} maxLength={300} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} />
              </Field>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
