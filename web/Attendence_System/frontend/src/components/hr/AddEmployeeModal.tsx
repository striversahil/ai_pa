import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import type { HrEmployee } from "../../lib/types";
import { Button, Field, Modal, Notice } from "../UI";

interface Props {
  open: boolean;
  token: string;
  employee: HrEmployee | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onUnauthorized: (failure: unknown) => boolean;
}

interface Draft {
  name: string;
  employeeCode: string;
  designation: string;
  department: string;
  email: string;
  shiftStart: string;
  shiftEnd: string;
  active: boolean;
}

const EMPTY: Draft = {
  name: "",
  employeeCode: "",
  designation: "",
  department: "",
  email: "",
  shiftStart: "09:00",
  shiftEnd: "18:00",
  active: true,
};

export default function AddEmployeeModal({ open, token, employee, onClose, onSaved, onUnauthorized }: Props) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setDraft(employee ? {
      name: employee.name,
      employeeCode: employee.employeeCode ?? "",
      designation: employee.designation ?? "",
      department: employee.department ?? "",
      email: employee.email ?? "",
      shiftStart: employee.shiftStart,
      shiftEnd: employee.shiftEnd,
      active: Boolean(employee.active),
    } : EMPTY);
  }, [open, employee]);

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function submit(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    if (draft.name.trim().length < 2) {
      setError("Enter the employee name.");
      return;
    }
    if (draft.shiftStart >= draft.shiftEnd && !(draft.shiftEnd <= "06:00")) {
      setError("The shift must end after it starts, or run past midnight.");
      return;
    }
    setBusy(true);
    setError("");
    const body = {
      name: draft.name.trim(),
      employeeCode: draft.employeeCode.trim(),
      designation: draft.designation.trim(),
      department: draft.department.trim(),
      email: draft.email.trim(),
      shiftStart: draft.shiftStart,
      shiftEnd: draft.shiftEnd,
      active: draft.active,
    };
    try {
      if (employee) {
        await api.updateEmployee(token, employee.id, body);
        onSaved(`${draft.name.trim()} updated.`);
      } else {
        await api.addEmployee(token, body);
        onSaved(`${draft.name.trim()} added. Pair their phone next.`);
      }
      onClose();
    } catch (failure) {
      if (!onUnauthorized(failure)) setError(failure instanceof Error ? failure.message : "Could not save the employee.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={employee ? "Edit employee" : "Add employee"}
      subtitle={employee ? employee.name : "Register a staff member for attendance."}
      wide
      footer={(<>
        <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button onClick={submit} loading={busy}>{employee ? "Save changes" : "Add employee"}</Button>
      </>)}
    >
      <form className="hr-form-grid" onSubmit={submit}>
        {error && <div className="hr-form-span"><Notice tone="error">{error}</Notice></div>}
        <div className="hr-form-span">
          <Field label="Full name" required>
            <input className="input" value={draft.name} maxLength={80} onChange={(event) => update("name", event.target.value)} autoFocus />
          </Field>
        </div>
        <Field label="Employee code" hint="Used on reports. Defaults to BUI-###">
          <input className="input" value={draft.employeeCode} maxLength={30} onChange={(event) => update("employeeCode", event.target.value)} placeholder="BUI-001" />
        </Field>
        <Field label="Department">
          <input className="input" value={draft.department} maxLength={80} onChange={(event) => update("department", event.target.value)} placeholder="Production" />
        </Field>
        <Field label="Designation">
          <input className="input" value={draft.designation} maxLength={80} onChange={(event) => update("designation", event.target.value)} placeholder="Machine operator" />
        </Field>
        <Field label="Email" hint="Optional. Never used to sign in.">
          <input className="input" type="email" value={draft.email} maxLength={160} onChange={(event) => update("email", event.target.value)} />
        </Field>
        <Field label="Shift start">
          <input className="input" type="time" value={draft.shiftStart} onChange={(event) => update("shiftStart", event.target.value)} />
        </Field>
        <Field label="Shift end">
          <input className="input" type="time" value={draft.shiftEnd} onChange={(event) => update("shiftEnd", event.target.value)} />
        </Field>
        <div className="hr-form-span">
          <label className="hr-check">
            <input type="checkbox" checked={draft.active} onChange={(event) => update("active", event.target.checked)} />
            <span><strong>Active</strong><small>Only active employees appear in daily attendance and can pair a device.</small></span>
          </label>
        </div>
      </form>
    </Modal>
  );
}
