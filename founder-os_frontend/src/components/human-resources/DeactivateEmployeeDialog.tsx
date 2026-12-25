"use client";

// DeactivateEmployeeDialog — the two-step confirmation for deactivating an
// employee (shared popup component). Inactive is supreme: the first dialog
// explains every consequence, the second is the final commit.
import { useEffect, useState } from "react";
import ConfirmDialog from "../ui/ConfirmDialog";

export default function DeactivateEmployeeDialog({
  employeeName,
  busy = false,
  onCancel,
  onConfirm,
}: {
  /** Non-empty opens the flow for this person; null/"" closes it. */
  employeeName: string | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);

  useEffect(() => {
    if (employeeName) setStep(1);
  }, [employeeName]);

  if (!employeeName) return null;

  if (step === 1) {
    return (
      <ConfirmDialog
        open
        danger
        title={`Deactivate ${employeeName}?`}
        message={
          <>
            Deactivating <b>{employeeName}</b> will:
            <ul className="mt-2 list-disc space-y-1 pl-4">
              <li>block their platform access immediately, even if they still hold dashboard roles;</li>
              <li>remove them from the Sales leaderboard and every region assignment;</li>
              <li>clear their Team Lead link and follow-up assignment.</li>
            </ul>
            <p className="mt-2">If they are reactivated later they return as <b>Unassigned</b> and the sales head must reassign them.</p>
          </>
        }
        confirmLabel="Continue"
        cancelLabel="Cancel"
        onCancel={onCancel}
        onConfirm={() => setStep(2)}
      />
    );
  }

  return (
    <ConfirmDialog
      open
      danger
      busy={busy}
      title="Confirm deactivation"
      message={
        <>
          This is the final confirmation. <b>{employeeName}</b> will be signed out of the platform and removed from sales until HR reactivates them and the sales head reassigns their seat and regions.
        </>
      }
      confirmLabel="Deactivate employee"
      cancelLabel="Back"
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}
