import { useMemo, useState } from "react";
import { Smartphone, Trash2 } from "lucide-react";
import { api } from "../../lib/api";
import { formatDateTime, relativeTime } from "../../lib/format";
import { useAsync } from "../../lib/useAsync";
import type { HrDevice } from "../../lib/types";
import { Badge, Button, ConfirmDialog, EmptyState, Notice, Spinner } from "../UI";

interface Props {
  token: string;
  reloadKey: number;
  onUnauthorized: (failure: unknown) => boolean;
}

type Filter = "active" | "revoked" | "all";

export default function DevicesTab({ token, reloadKey, onUnauthorized }: Props) {
  const [filter, setFilter] = useState<Filter>("active");
  const [revoking, setRevoking] = useState<HrDevice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const state = useAsync(() => api.getDevices(token), [token, reloadKey], onUnauthorized);
  const devices = state.data?.devices ?? [];
  const activeCount = devices.filter((device) => !device.revokedAt).length;
  const revokedCount = devices.length - activeCount;

  const visible = useMemo(() => {
    if (filter === "active") return devices.filter((device) => !device.revokedAt);
    if (filter === "revoked") return devices.filter((device) => device.revokedAt);
    return devices;
  }, [devices, filter]);

  async function revoke() {
    if (!revoking) return;
    setBusy(true);
    setError("");
    try {
      await api.revokeDevice(token, revoking.id);
      setNotice(`${revoking.employeeName}’s device was revoked.`);
      setRevoking(null);
      state.reload();
    } catch (failure) {
      if (!onUnauthorized(failure)) setError(failure instanceof Error ? failure.message : "Could not revoke the device.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hr-tab">
      <div className="hr-toolbar">
        <div className="hr-segmented" role="group" aria-label="Device filter">
          {(["active", "revoked", "all"] as Filter[]).map((key) => (
            <button key={key} className={filter === key ? "is-active" : ""} onClick={() => setFilter(key)}>
              {key === "active" ? `Active (${activeCount})` : key === "revoked" ? `Revoked (${revokedCount})` : `All (${devices.length})`}
            </button>
          ))}
        </div>
        <span className="muted">Only paired phones can submit attendance.</span>
      </div>

      {notice && <Notice tone="success">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {state.error && <Notice tone="error">{state.error}</Notice>}

      <div className="hr-panel">
        {state.loading && !state.data ? (
          <div className="hr-panel-loading"><Spinner label="Loading devices" /></div>
        ) : visible.length === 0 ? (
          <EmptyState icon={<Smartphone size={20} />} title={filter === "revoked" ? "No revoked devices" : "No paired devices yet"}>
            Pair a phone from the Employees tab with a one-time code.
          </EmptyState>
        ) : (
          <table className="hr-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Device</th>
                <th>Paired</th>
                <th>Last seen</th>
                <th>Status</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((device) => (
                <tr key={device.id} className={device.revokedAt ? "is-inactive" : ""}>
                  <td>
                    <div className="hr-person">
                      <span className="hr-person-name">{device.employeeName}</span>
                      <span className="hr-person-meta">{[device.employeeCode, device.department].filter(Boolean).join(" · ")}</span>
                    </div>
                  </td>
                  <td data-label="Device"><span className="hr-device-label"><Smartphone size={14} />{device.label || "Unnamed device"}</span></td>
                  <td className="mono" data-label="Paired">{formatDateTime(device.createdAt)}</td>
                  <td data-label="Last seen">{device.lastSeenAt ? relativeTime(device.lastSeenAt) : "—"}</td>
                  <td data-label="Status"><Badge tone={device.revokedAt ? "muted" : "success"}>{device.revokedAt ? "Revoked" : "Paired"}</Badge></td>
                  <td className="hr-cell-action">
                    {!device.revokedAt && (
                      <Button variant="danger" size="sm" icon={<Trash2 size={14} />} onClick={() => setRevoking(device)}>Revoke</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(revoking)}
        onClose={() => setRevoking(null)}
        onConfirm={revoke}
        busy={busy}
        danger
        title="Revoke this device?"
        confirmLabel="Revoke device"
      >
        {revoking && (
          <p>
            <strong>{revoking.employeeName}</strong>’s {revoking.label || "device"} will no longer be able to mark attendance.
            They can pair a new phone with a fresh code. This is logged and sent to the CRM queue.
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}
