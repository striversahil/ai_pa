import { useState, type FormEvent } from "react";
import { ArrowRight, KeyRound, MapPin, QrCode, ShieldCheck } from "lucide-react";
import { api } from "../../lib/api";
import { Button, Logo, Notice } from "../UI";

export default function HrLogin({ onSuccess }: { onSuccess: (token: string, expiresAt: string) => void }) {
  const [passcode, setPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (passcode.trim().length < 6) {
      setError("Enter the HR passcode.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api.hrLogin(passcode.trim().toUpperCase());
      onSuccess(result.token, result.expiresAt);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hr-login">
      <section className="hr-login-art">
        <Logo light subtitle="HR console" />
        <div className="hr-login-art-copy">
          <p className="eyebrow">Attendance control</p>
          <h1>Every check-in, verified twice.</h1>
          <p>
            Staff check in by scanning the office QR while standing inside the
            geofence on a paired device. HR reviews the record, corrects entries
            and keeps the queue in sync.
          </p>
        </div>
        <ul className="hr-login-points">
          <li><QrCode size={16} /><span>Rotating office QR codes</span></li>
          <li><MapPin size={16} /><span>High-accuracy location checks</span></li>
          <li><ShieldCheck size={16} /><span>One paired device per person</span></li>
        </ul>
      </section>
      <section className="hr-login-form">
        <form onSubmit={submit}>
          <span className="hr-login-icon"><KeyRound size={22} /></span>
          <h2>HR sign in</h2>
          <p className="muted">Use the HR passcode issued to the attendance administrator.</p>
          {error && <Notice tone="error">{error}</Notice>}
          <label className="field">
            <span className="field-label">HR passcode</span>
            <input
              className="input hr-passcode"
              type="password"
              autoComplete="current-password"
              placeholder="BUI-XXXX-XXXX-XXXX"
              value={passcode}
              onChange={(event) => setPasscode(event.target.value.toUpperCase())}
              autoFocus
            />
          </label>
          <Button type="submit" size="lg" loading={busy} icon={<ArrowRight size={17} />}>
            Open the console
          </Button>
          <p className="hr-login-foot">Sessions last 8 hours and stay on this browser tab.</p>
        </form>
      </section>
    </div>
  );
}
