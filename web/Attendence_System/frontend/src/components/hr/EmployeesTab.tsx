import { useMemo, useState } from "react";
import { Pencil, Plus, Search, Smartphone, UserRound } from "lucide-react";
import { api } from "../../lib/api";
import { formatTime, statusMeta } from "../../lib/format";
import { useAsync } from "../../lib/useAsync";
import type { HrEmployee } from "../../lib/types";
import { Badge, Button, EmptyState, Notice, Spinner } from "../UI";
import AddEmployeeModal from "./AddEmployeeModal";
import PairModal from "./PairModal";

interface Props {
  token: string;
  reloadKey: number;
  onUnauthorized: (failure: unknown) => boolean;
}

export default function EmployeesTab({ token, reloadKey, onUnauthorized }: Props) {
  const [query, setQuery] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<HrEmployee | null>(null);
  const [pairing, setPairing] = useState<HrEmployee | null>(null);
  const [notice, setNotice] = useState("");

  const state = useAsync(() => api.getEmployees(token), [token, reloadKey], onUnauthorized);
  const employees = state.data?.employees ?? [];

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return employees;
    return employees.filter((employee) => [employee.name, employee.employeeCode, employee.department, employee.designation]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(needle)));
  }, [employees, query]);

  const activeCount = employees.filter((employee) => employee.active).length;

  function openNew() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(employee: HrEmployee) {
    setEditing(employee);
    setFormOpen(true);
  }

  function saved(message: string) {
    setNotice(message);
    state.reload();
  }

  return (
    <div className="hr-tab">
      <div className="hr-toolbar">
        <label className="hr-search">
          <Search size={16} />
          <input placeholder="Search name, code or department" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <div className="hr-toolbar-meta">
          <span className="muted">{activeCount} active · {employees.length - activeCount} inactive</span>
          <Button icon={<Plus size={16} />} onClick={openNew}>Add employee</Button>
        </div>
      </div>

      {notice && <Notice tone="success">{notice}</Notice>}
      {state.error && <Notice tone="error">{state.error}</Notice>}

      <div className="hr-panel">
        {state.loading && !state.data ? (
          <div className="hr-panel-loading"><Spinner label="Loading employees" /></div>
        ) : filtered.length === 0 ? (
          <EmptyState icon={<UserRound size={20} />} title={query ? "No matching employee" : "No employees yet"}>
            {query ? "Try another name, code or department." : "Add the first staff member to start marking attendance."}
          </EmptyState>
        ) : (
          <table className="hr-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Shift</th>
                <th>Today</th>
                <th>Devices</th>
                <th>Status</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((employee) => {
                const meta = employee.todayStatus ? statusMeta(employee.todayStatus) : null;
                return (
                  <tr key={employee.id} className={employee.active ? "" : "is-inactive"}>
                    <td>
                      <div className="hr-person">
                        <span className="hr-person-name">{employee.name}</span>
                        <span className="hr-person-meta">{[employee.employeeCode, employee.designation, employee.department].filter(Boolean).join(" · ")}</span>
                      </div>
                    </td>
                    <td className="mono" data-label="Shift">{formatTime(employee.shiftStart)} – {formatTime(employee.shiftEnd)}</td>
                    <td data-label="Today">
                      {meta ? (
                        <span className="hr-today">
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                          <small>{formatTime(employee.todayIn)}</small>
                        </span>
                      ) : <span className="muted">Not marked</span>}
                    </td>
                    <td data-label="Devices">
                      <span className={employee.activeDevices ? "hr-device-ok" : "hr-device-none"}>
                        <Smartphone size={14} />
                        {employee.activeDevices ? employee.activeDevices : "None"}
                      </span>
                    </td>
                    <td data-label="Status"><Badge tone={employee.active ? "success" : "muted"}>{employee.active ? "Active" : "Inactive"}</Badge></td>
                    <td className="hr-cell-action">
                      <div className="hr-row-actions">
                        <Button size="sm" variant="secondary" icon={<Smartphone size={14} />} disabled={!employee.active} onClick={() => setPairing(employee)}>
                          Pair
                        </Button>
                        <button className="icon-btn" aria-label={`Edit ${employee.name}`} onClick={() => openEdit(employee)}>
                          <Pencil size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <AddEmployeeModal
        open={formOpen}
        token={token}
        employee={editing}
        onClose={() => setFormOpen(false)}
        onSaved={saved}
        onUnauthorized={onUnauthorized}
      />
      <PairModal
        open={Boolean(pairing)}
        token={token}
        employee={pairing}
        onClose={() => { setPairing(null); state.reload(); }}
        onUnauthorized={onUnauthorized}
      />
    </div>
  );
}
