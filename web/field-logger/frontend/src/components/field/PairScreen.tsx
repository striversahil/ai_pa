// PairScreen — pair this phone with the 6-digit code from the Sales Dashboard.
// Visual language follows the Attendance app's one-time pairing screen.
import { useState, type FormEvent } from "react";
import { ArrowRight, ClipboardCheck, KeyRound, MapPin, ShieldCheck } from "lucide-react";
import { pairDevice } from "../../lib/api";
import { saveDevice, type FieldStoredDevice } from "../../lib/storage";
import { Button, Field, Logo, Notice } from "../UI";

function digits(raw: string): string {
  return raw.replace(/\D+/g, "").slice(0, 6);
}

export default function PairScreen({ onPaired, notice }: {
  onPaired: (d: FieldStoredDevice) => void;
  notice?: string;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (code.length !== 6) { setError("Enter the 6-digit code from the Sales Dashboard."); return; }
    setBusy(true);
    setError(null);
    try {
      const out = await pairDevice(digits(code), navigator.platform ?? "web");
      onPaired({
        token: out.token, deviceId: out.device.id,
        memberId: out.member.id, memberName: out.member.name,
        label: out.device.label, pairedAt: new Date().toISOString(),
      });
    } catch (e: any) {
      setError(e?.message ?? "Pairing failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="pair-page">
      <section className="pair-hero">
        <Logo light />
        <div className="pair-hero-copy">
          <p className="eyebrow">One-time device pairing</p>
          <h1>Every visit,<br /><em>on record.</em></h1>
          <p className="pair-lead">Pair this phone once and your field days file themselves. Client visits and daily expenses reach the Sales Dashboard for review.</p>
          <div className="pair-points">
            <div><span><KeyRound size={17} /></span><p><strong>Pair once</strong><small>The Sales Controller issues a six-digit code.</small></p></div>
            <div><span><MapPin size={17} /></span><p><strong>District detected</strong><small>Your current district is detected from GPS for client search.</small></p></div>
            <div><span><ClipboardCheck size={17} /></span><p><strong>Filed for review</strong><small>Visits and expenses arrive as drafts.</small></p></div>
          </div>
        </div>
        <p className="pair-hero-foot"><ShieldCheck size={13} /> The pairing token stays in this browser until the phone is unpaired.</p>
      </section>

      <section className="pair-panel">
        <div className="pair-form-wrap">
          <div className="pair-kicker"><span><KeyRound size={15} /></span> Field sign-in</div>
          <h2>Pair this phone</h2>
          <p className="pair-sub">Ask the Sales Controller for a six-digit code from Sales → Controller → Field Logger pairing. The code works once.</p>
          {notice && <div className="pair-notice">{notice}</div>}
          <form className="stack gap-16" onSubmit={submit}>
            <Field label="Pairing code" required hint="Exactly six digits. Letters and spaces are ignored.">
              <input
                className="input input-code"
                value={code}
                onChange={(event) => setCode(digits(event.target.value))}
                type="tel"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                placeholder="000000"
                aria-label="Six digit pairing code"
                autoFocus
              />
            </Field>
            {error && <Notice tone="error">{error}</Notice>}
            <Button type="submit" size="lg" loading={busy} icon={<ArrowRight size={18} />} className="pair-submit">Continue</Button>
          </form>
          <div className="pair-trust">
            <ShieldCheck size={15} />
            <p>Pairing keeps a private device token in this browser. The Sales Dashboard can revoke it at any time. Never share your code.</p>
          </div>
          <p className="pair-hr-link">Sales team? <a href="https://founder-os-frontend.pages.dev/sales">Open the Sales Controller in Founder OS</a></p>
        </div>
      </section>
    </main>
  );
}
