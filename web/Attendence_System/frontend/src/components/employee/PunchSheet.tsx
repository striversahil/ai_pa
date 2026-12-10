import { useEffect, useRef, useState } from "react";
import { Check, CheckCircle2, Crosshair, LocateFixed, MapPin, ScanLine, ShieldCheck, TriangleAlert } from "lucide-react";
import { api, ApiError } from "../../lib/api";
import { getAccurateFix, type GeoFix } from "../../lib/geo";
import { accuracyLabel, formatTime } from "../../lib/format";
import type { MeResponse, PunchResponse } from "../../lib/types";
import { Button, Modal, Notice, Spinner } from "../UI";
import QrScannerView from "./QrScannerView";

type Step = "scan" | "locate" | "confirm" | "success";

export default function PunchSheet({
  open, me, token, onClose, onSuccess, onUnauthorized,
}: {
  open: boolean;
  me: MeResponse;
  token: string;
  onClose: () => void;
  onSuccess: () => void;
  onUnauthorized: () => void;
}) {
  const kind = me.nextKind === "out" ? "out" : "in";
  const target = me.site?.maxAccuracyM ?? 50;
  const [step, setStep] = useState<Step>("scan");
  const [scanAttempt, setScanAttempt] = useState(0);
  const [scanError, setScanError] = useState("");
  const [qr, setQr] = useState("");
  const [fix, setFix] = useState<GeoFix | null>(null);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<PunchResponse | null>(null);
  const punchId = useRef<string | null>(null);
  const alive = useRef(true);

  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => {
    if (!open) return;
    setStep("scan"); setScanError(""); setQr(""); setFix(null); setLocationError(""); setError("");
    setSubmitting(false); setResult(null); punchId.current = null; setLocationBusy(false);
    setScanAttempt((value) => value + 1);
  }, [open]);

  async function locate() {
    setStep("locate");
    setLocationBusy(true);
    setLocationError("");
    setError("");
    setFix(null);
    try {
      const next = await getAccurateFix(target, 26000, (update) => { if (alive.current) setFix(update); });
      if (!alive.current) return;
      setFix(next);
      if (next.accuracyM > target) {
        setLocationError(`The fix is ${accuracyLabel(next.accuracyM)}, but this office needs at least ${target} m accuracy. Move near a window or outdoors and try again.`);
        return;
      }
      setStep("confirm");
    } catch (err) {
      if (!alive.current) return;
      setLocationError(err instanceof Error ? err.message : "Could not get a location fix. Try again.");
    } finally {
      if (alive.current) setLocationBusy(false);
    }
  }

  function onDecoded(value: string) {
    if (!value.startsWith("FOSA1.")) {
      setScanError("That QR is not an attendance code. Scan the office QR shown by HR.");
      setScanAttempt((attempt) => attempt + 1);
      return;
    }
    setScanError("");
    setQr(value);
    void locate();
  }

  async function submit() {
    if (!fix || !qr) return;
    if (!punchId.current) punchId.current = crypto.randomUUID();
    setSubmitting(true);
    setError("");
    try {
      const response = await api.punch(token, {
        punchId: punchId.current,
        kind,
        qr,
        latitude: fix.latitude,
        longitude: fix.longitude,
        accuracyM: fix.accuracyM,
        capturedAt: fix.capturedAt,
      });
      if (!alive.current) return;
      setResult(response);
      setStep("success");
      onSuccess();
    } catch (err) {
      if (!alive.current) return;
      const apiError = err instanceof ApiError ? err : null;
      setError(apiError?.message || "Could not record attendance. Try again.");
      if (apiError?.code === "device_unauthorized") { onUnauthorized(); return; }
      const code = apiError?.code ?? "";
      if (apiError && ["already_checked_in", "already_checked_out", "open_checkout_required"].includes(code)) onSuccess();
      if (apiError && ["stale_location", "poor_accuracy", "outside_radius"].includes(code)) {
        punchId.current = null;
        setLocationError(apiError.message);
        setStep("locate");
      }
    } finally {
      if (alive.current) setSubmitting(false);
    }
  }

  const title = kind === "in" ? "Check in" : "Check out";
  const blocked = !me.site || !me.qrActive;
  const stepIndex = step === "scan" ? 0 : step === "locate" ? 1 : 2;
  const terminalError = error && (result === null) ? error : "";

  return (
    <Modal open={open} onClose={onClose} title={title} subtitle={me.site ? `${me.site.name} · ${me.site.radiusM} m geofence` : "Office setup is pending"}>
      {blocked ? (
        <div className="punch-blocked">
          <div className="punch-blocked-icon"><TriangleAlert size={24} /></div>
          <h3>{!me.site ? "Office location is not set yet" : "The office QR is paused"}</h3>
          <p>{!me.site ? "Ask HR to set the office location in the attendance panel. You can check in as soon as it is saved." : "Ask HR to generate a fresh QR from the attendance panel, then try again."}</p>
          <Button variant="secondary" onClick={onClose}>Close</Button>
        </div>
      ) : step === "success" ? (
        <div className="punch-success">
          <div className="success-ring"><CheckCircle2 size={34} /></div>
          <p className="eyebrow">Attendance recorded</p>
          <h3>{kind === "in" ? "You are checked in" : "You are checked out"}</h3>
          <p className="punch-success-copy">{formatTime(kind === "in" ? result?.day?.inTime : result?.day?.outTime)} · {me.site?.name ?? "Office"}</p>
          <div className="success-facts">
            <div><span>Location</span><strong>{result?.distanceM !== undefined ? `${Math.round(result.distanceM)} m from office` : "Verified"}</strong></div>
            <div><span>Accuracy</span><strong>{accuracyLabel(result?.accuracyM ?? fix?.accuracyM)}</strong></div>
            <div><span>Device</span><strong>{me.device.label || "Paired device"}</strong></div>
          </div>
          <Notice tone="success"><ShieldCheck size={15} /> Both the office QR and your high-accuracy location were verified on the server.</Notice>
          <Button size="lg" onClick={onClose}>Done</Button>
        </div>
      ) : (
        <div className="punch-flow">
          <div className="punch-steps">
            <span className={stepIndex === 0 ? "active" : stepIndex > 0 ? "done" : ""}><i>{stepIndex > 0 ? <Check size={11} /> : 1}</i> Scan QR</span>
            <span className={stepIndex === 1 ? "active" : stepIndex > 1 ? "done" : ""}><i>{stepIndex > 1 ? <Check size={11} /> : 2}</i> Location</span>
            <span className={stepIndex === 2 ? "active" : ""}><i>3</i> Confirm</span>
          </div>

          {step === "scan" && (
            <>
              {scanError && <Notice tone="error">{scanError}</Notice>}
              <QrScannerView key={scanAttempt} onDecoded={onDecoded} />
              <div className="punch-tip"><ScanLine size={16} /> The QR only works while HR keeps it active. Camera frames stay on this device.</div>
            </>
          )}

          {step === "locate" && (
            <div className="location-panel">
              <div className={`accuracy-orb ${fix && fix.accuracyM <= target ? "good" : ""}`}>
                <span className="accuracy-value">{fix ? `${Math.round(fix.accuracyM)}` : "—"}</span>
                <span className="accuracy-unit">metres</span>
              </div>
              <div className="location-copy">
                <p className="eyebrow">High-accuracy location</p>
                <h3>{locationBusy ? "Finding your exact position" : "Location needs a better fix"}</h3>
                <p>{locationBusy ? `Hold still. We need a fix within ${target} m of the office.` : locationError || `We need at least ${target} m accuracy. Move near a window or step outdoors.`}</p>
                {locationBusy && <Spinner label="Listening to GPS…" />}
                {!locationBusy && <Button variant="secondary" icon={<Crosshair size={16} />} onClick={() => void locate()}>Try location again</Button>}
              </div>
            </div>
          )}

          {step === "confirm" && fix && me.site && (
            <div className="confirm-panel">
              <div className="confirm-head">
                <div className="confirm-icon"><LocateFixed size={22} /></div>
                <div><p className="eyebrow">Ready to record</p><h3>{kind === "in" ? "Check in at" : "Check out from"} {me.site.name}</h3></div>
              </div>
              <div className="confirm-grid">
                <div><span><MapPin size={13} /> Location accuracy</span><strong>{accuracyLabel(fix.accuracyM)}</strong><small>Needs ≤ {target} m</small></div>
                <div><span><Crosshair size={13} /> Geofence</span><strong>Inside {me.site.radiusM} m</strong><small>Checked by the server</small></div>
                <div><span><ShieldCheck size={13} /> Device</span><strong>{me.device.label || "Paired device"}</strong><small>Pairing verified</small></div>
              </div>
              {terminalError && <Notice tone="error">{terminalError}</Notice>}
              <Button size="lg" loading={submitting} onClick={() => void submit()} icon={<Check size={18} />}>Record {title.toLowerCase()}</Button>
              <button className="text-link" onClick={() => void locate()} disabled={submitting}>Take a fresh location</button>
            </div>
          )}

        </div>
      )}
    </Modal>
  );
}