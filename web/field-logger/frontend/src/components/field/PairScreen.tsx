// PairScreen — pair this phone with the 6-digit code from the Sales Dashboard.
import { useState } from "react";
import { pairDevice } from "../../lib/api";
import { saveDevice, type FieldStoredDevice } from "../../lib/storage";

function digits(raw: string): string {
  return raw.replace(/\D+/g, "").slice(0, 6);
}

export default function PairScreen({ onPaired }: { onPaired: (d: FieldStoredDevice) => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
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
    <div className="fl-wrap" style={{ justifyContent: "center" }}>
      <div>
        <p className="fl-eyebrow">Field Logger</p>
        <h1 className="fl-title">Pair this phone</h1>
        <p className="fl-sub">Ask for a 6-digit code from the Sales Dashboard → Field Logger pairing.</p>
      </div>
      <input
        className="fl-input fl-code"
        value={code}
        onChange={(e) => setCode(digits(e.target.value))}
        type="tel"
        inputMode="numeric"
        pattern="[0-9]*"
        maxLength={6}
        autoComplete="one-time-code"
        aria-label="6-digit pairing code"
        placeholder="123456"
      />
      {error && <p className="fl-error">{error}</p>}
      <button type="button" className="fl-btn" disabled={busy || code.length !== 6} onClick={submit}>
        {busy ? "Pairing…" : "Pair this phone"}
      </button>
    </div>
  );
}
