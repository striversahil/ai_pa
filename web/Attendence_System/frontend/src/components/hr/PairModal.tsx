import { useCallback, useEffect, useState } from "react";
import { Check, Copy, RefreshCw, ShieldCheck } from "lucide-react";
import { api } from "../../lib/api";
import { copyText } from "../../lib/format";
import type { HrEmployee, PairingCodeResponse } from "../../lib/types";
import { Button, Modal, Notice, Spinner } from "../UI";

interface Props {
  open: boolean;
  token: string;
  employee: HrEmployee | null;
  onClose: () => void;
  onUnauthorized: (failure: unknown) => boolean;
}

export default function PairModal({ open, token, employee, onClose, onUnauthorized }: Props) {
  const [code, setCode] = useState<PairingCodeResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [remaining, setRemaining] = useState(0);

  const generate = useCallback(async () => {
    if (!employee) return;
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      setCode(await api.createPairingCode(token, employee.id));
    } catch (failure) {
      if (!onUnauthorized(failure)) setError(failure instanceof Error ? failure.message : "Could not create a pairing code.");
    } finally {
      setBusy(false);
    }
  }, [employee, token, onUnauthorized]);

  useEffect(() => {
    if (!open) {
      setCode(null);
      setError("");
      return;
    }
    void generate();
  }, [open, generate]);

  useEffect(() => {
    if (!code) return;
    const tick = () => setRemaining(Math.max(0, Math.round((Date.parse(code.expiresAt) - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [code]);

  async function copy() {
    if (!code) return;
    setCopied(await copyText(code.code));
    window.setTimeout(() => setCopied(false), 2200);
  }

  const minutes = Math.floor(remaining / 60);
  const seconds = String(remaining % 60).padStart(2, "0");

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pair a device"
      subtitle={employee ? `Give this code to ${employee.name}` : undefined}
      footer={(<>
        <Button variant="secondary" onClick={onClose}>Done</Button>
        <Button icon={<RefreshCw size={15} />} onClick={generate} loading={busy}>New code</Button>
      </>)}
    >
      <div className="hr-pair">
        {error && <Notice tone="error">{error}</Notice>}
        {busy && !code && <div className="hr-pair-loading"><Spinner label="Creating a code" /></div>}
        {code && (
          <>
            <p className="hr-pair-label">One-time pairing code</p>
            <div className="hr-pair-code" aria-label={`Pairing code ${code.code}`}>
              {code.code.split("").map((digit, index) => <span key={`${digit}-${index}`}>{digit}</span>)}
            </div>
            <div className="hr-pair-meta">
              <span className={`hr-pair-timer ${remaining === 0 ? "is-expired" : ""}`}>
                {remaining > 0 ? `Expires in ${minutes}:${seconds}` : "Expired — generate a new code"}
              </span>
              <button className="btn btn-ghost btn-sm" onClick={copy}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
                <span>{copied ? "Copied" : "Copy code"}</span>
              </button>
            </div>
            <div className="hr-pair-steps">
              <p><strong>1.</strong> Open the attendance link on the employee’s phone.</p>
              <p><strong>2.</strong> They enter this code and pair the phone.</p>
              <p><strong>3.</strong> The phone can then scan the office QR to check in.</p>
            </div>
          </>
        )}
        <Notice tone="info">
          <span className="hr-inline-icon"><ShieldCheck size={15} /></span>
          The code works once for 15 minutes. The phone stays paired until HR revokes it.
        </Notice>
      </div>
    </Modal>
  );
}
