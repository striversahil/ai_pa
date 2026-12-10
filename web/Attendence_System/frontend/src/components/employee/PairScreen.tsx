import { useState, type FormEvent } from "react";
import { ArrowRight, KeyRound, LockKeyhole, MapPin, ScanLine, ShieldCheck } from "lucide-react";
import { api, ApiError } from "../../lib/api";
import { suggestDeviceLabel } from "../../lib/storage";
import type { PairResponse } from "../../lib/types";
import { Button, Field, Logo, Notice } from "../UI";

export default function PairScreen({ onPaired, notice }: { onPaired: (result: PairResponse) => void; notice?: string }) {
  const [code, setCode] = useState("");
  const [label, setLabel] = useState(suggestDeviceLabel());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (code.length !== 6) { setError("Enter the 6-digit code from HR."); return; }
    setBusy(true);
    setError("");
    try {
      const result = await api.pair(code, label.trim() || "My phone");
      onPaired(result);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not pair this device. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="pair-page">
      <section className="pair-hero">
        <Logo light subtitle="Secure attendance" />
        <div className="pair-hero-copy">
          <p className="eyebrow">One-time device pairing</p>
          <h1>Your presence,<br /><em>verified.</em></h1>
          <p className="pair-lead">A calmer way to mark attendance. Stand at the office, scan the QR, and let a high-accuracy location fix do the rest.</p>
          <div className="pair-points">
            <div><span><ScanLine size={17} /></span><p><strong>Scan the office QR</strong><small>The code only works while it is active.</small></p></div>
            <div><span><MapPin size={17} /></span><p><strong>Be inside the geofence</strong><small>No more manual entry or exit registers.</small></p></div>
            <div><span><ShieldCheck size={17} /></span><p><strong>Pair once, stay known</strong><small>This device is remembered until HR revokes it.</small></p></div>
          </div>
        </div>
        <p className="pair-hero-foot"><LockKeyhole size={13} /> Location is checked in the moment. It is never tracked in the background.</p>
      </section>
      <section className="pair-panel">
        <div className="pair-form-wrap">
          <div className="pair-kicker"><span><KeyRound size={15} /></span> Employee sign-in</div>
          <h2>Pair this device</h2>
          <p className="pair-sub">Ask HR for a six-digit pairing code from the attendance desk. The code works once and expires in 15 minutes.</p>
          {notice && <div className="pair-notice">{notice}</div>}
          <form className="stack gap-16" onSubmit={submit}>
            <Field label="Pairing code" required hint="Exactly six digits. Letters and spaces are ignored.">
              <input
                className="input input-code"
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                aria-label="Six digit pairing code"
                autoFocus
              />
            </Field>
            <Field label="Name this device" hint="This helps HR recognise the phone or browser.">
              <input className="input" value={label} onChange={(event) => setLabel(event.target.value.slice(0, 60))} placeholder="My phone" />
            </Field>
            {error && <Notice tone="error">{error}</Notice>}
            <Button type="submit" size="lg" loading={busy} icon={<ArrowRight size={18} />} className="pair-submit">Continue</Button>
          </form>
          <div className="pair-trust">
            <ShieldCheck size={15} />
            <p>Pairing keeps a private device token in this browser. HR can revoke it at any time. Never share your code.</p>
          </div>
          <p className="pair-hr-link">HR team? <a href="https://founder-os-frontend.pages.dev/human-resources">Open the attendance desk in Founder OS</a></p>
        </div>
      </section>
    </main>
  );
}