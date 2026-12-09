import { useState } from "react";
import { Inbox, RadioTower } from "lucide-react";
import { api } from "../../lib/api";
import { formatDateTime, relativeTime } from "../../lib/format";
import { useAsync } from "../../lib/useAsync";
import type { QueueEvent } from "../../lib/types";
import { Badge, EmptyState, Notice, Spinner } from "../UI";

interface Props {
  token: string;
  reloadKey: number;
  onUnauthorized: (failure: unknown) => boolean;
}

const TONES: Record<string, string> = {
  "attendance.punch": "teal",
  "attendance.hr-edit": "info",
  "attendance.device.paired": "success",
  "attendance.device.revoked": "danger",
  "attendance.device.unpaired": "warning",
};

function payloadText(event: QueueEvent): string {
  if (event.payload) return JSON.stringify(event.payload, null, 2);
  try {
    return JSON.stringify(JSON.parse(event.payloadJson), null, 2);
  } catch {
    return event.payloadJson;
  }
}

function readRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function describe(event: QueueEvent): string {
  const payload = event.payload || {};
  const attendance = readRecord(payload.attendance);
  const location = readRecord(payload.location);
  const device = readRecord(payload.device);
  if (event.type === "attendance.punch" && attendance) {
    const kind = String(attendance.kind || "").toUpperCase();
    const parts = [attendance.date, kind, attendance.atTime];
    if (location?.distanceM !== undefined) parts.push(`${Math.round(Number(location.distanceM))} m from office`);
    return parts.filter(Boolean).join(" · ");
  }
  if (event.type === "attendance.hr-edit" && attendance) {
    return [attendance.date, attendance.inTime ? `in ${attendance.inTime}` : null, attendance.outTime ? `out ${attendance.outTime}` : null]
      .filter(Boolean)
      .join(" · ");
  }
  if (event.type.startsWith("attendance.device")) {
    return device?.label ? String(device.label) : "Device event";
  }
  return "—";
}

export default function QueueTab({ token, reloadKey, onUnauthorized }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const state = useAsync(() => api.getQueue(token, 100), [token, reloadKey], onUnauthorized);
  const events = state.data?.events ?? [];
  const pending = state.data?.pending ?? 0;

  return (
    <div className="hr-tab">
      <div className="hr-toolbar">
        <div className="hr-toolbar-meta">
          <span className="hr-queue-count"><RadioTower size={16} />{pending} waiting in the outbox</span>
          <span className="muted">Every punch is written to D1 and the crm queue.</span>
        </div>
      </div>

      {pending > 0 && (
        <Notice tone="warning">
          {pending} event{pending === 1 ? "" : "s"} could not be sent yet. The worker retries every 5 minutes; nothing is lost.
        </Notice>
      )}
      {state.error && <Notice tone="error">{state.error}</Notice>}

      <div className="hr-panel">
        {state.loading && !state.data ? (
          <div className="hr-panel-loading"><Spinner label="Loading queue events" /></div>
        ) : events.length === 0 ? (
          <EmptyState icon={<Inbox size={20} />} title="No events yet">
            Attendance punches, HR edits and device changes appear here once they are consumed from the crm queue.
          </EmptyState>
        ) : (
          <ul className="hr-queue-list">
            {events.map((event) => {
              const expanded = open === event.id;
              return (
                <li key={event.id} className={expanded ? "is-open" : ""}>
                  <button className="hr-queue-row" onClick={() => setOpen(expanded ? null : event.id)}>
                    <Badge tone={TONES[event.type] || "muted"}>{event.type.replace("attendance.", "")}</Badge>
                    <div className="hr-queue-main">
                      <strong>{event.employeeName || "System"}</strong>
                      <span>{describe(event)}</span>
                    </div>
                    <div className="hr-queue-time">
                      <span>{relativeTime(event.receivedAt)}</span>
                      <small>{formatDateTime(event.receivedAt)}</small>
                    </div>
                  </button>
                  {expanded && (
                    <pre className="hr-queue-json">{payloadText(event)}</pre>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
