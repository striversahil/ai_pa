import { useEffect, useState } from "react";
import { CheckCircle2, Download, LocateFixed, QrCode, RefreshCw, ShieldOff, TriangleAlert } from "lucide-react";
import { api } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import { getAccurateFix } from "../../lib/geo";
import { downloadDataUrl, qrDataUrl } from "../../lib/qr";
import type { QrInfo, SiteDetail } from "../../lib/types";
import { Button, ConfirmDialog, Field, Modal, Notice, Spinner } from "../UI";

interface Props {
  open: boolean;
  token: string;
  onClose: () => void;
  onChanged: () => void;
  onUnauthorized: (failure: unknown) => boolean;
}

interface FormState {
  name: string;
  latitude: string;
  longitude: string;
  radiusM: string;
  maxAccuracyM: string;
}

const DEFAULT_FORM: FormState = { name: "Head office", latitude: "", longitude: "", radiusM: "150", maxAccuracyM: "50" };

function formFrom(site: SiteDetail): FormState {
  return {
    name: site.name,
    latitude: String(site.latitude),
    longitude: String(site.longitude),
    radiusM: String(site.radiusM),
    maxAccuracyM: String(site.maxAccuracyM),
  };
}

export default function QrModal({ open, token, onClose, onChanged, onUnauthorized }: Props) {
  const [site, setSite] = useState<SiteDetail | null>(null);
  const [form, setForm] = useState<FormState>(DEFAULT_FORM);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<"save" | "qr" | "rotate" | "disable" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [locating, setLocating] = useState(false);
  const [qrImage, setQrImage] = useState("");
  const [confirm, setConfirm] = useState<"rotate" | "disable" | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    setError("");
    setNotice("");
    api.getSite(token)
      .then((response) => {
        if (!alive) return;
        setSite(response.site);
        setForm(response.site ? formFrom(response.site) : DEFAULT_FORM);
      })
      .catch((failure) => {
        if (!alive || onUnauthorized(failure)) return;
        setError(failure instanceof Error ? failure.message : "Could not load the office setup.");
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [open, token, onUnauthorized]);

  useEffect(() => {
    const payload = site?.qr?.payload;
    if (!payload) { setQrImage(""); return; }
    let alive = true;
    void qrDataUrl(payload).then((url) => { if (alive) setQrImage(url); });
    return () => { alive = false; };
  }, [site?.qr?.payload]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function applyQr(next: QrInfo) {
    setSite((current) => (current ? { ...current, qr: next } : current));
    onChanged();
  }

  async function locate() {
    setLocating(true);
    setError("");
    try {
      const fix = await getAccurateFix(40, 20000);
      setForm((current) => ({
        ...current,
        latitude: fix.latitude.toFixed(6),
        longitude: fix.longitude.toFixed(6),
      }));
      setNotice(`Location captured with ±${Math.round(fix.accuracyM)} m accuracy. Save to apply it.`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not read this device’s location.");
    } finally {
      setLocating(false);
    }
  }

  async function saveSite() {
    setBusy("save");
    setError("");
    setNotice("");
    try {
      const result = await api.saveSite(token, {
        name: form.name.trim(),
        latitude: Number(form.latitude),
        longitude: Number(form.longitude),
        radiusM: Number(form.radiusM),
        maxAccuracyM: Number(form.maxAccuracyM),
      });
      setSite(result.site);
      setForm(formFrom(result.site));
      setNotice("Office location saved. Generate the QR when you are ready.");
      onChanged();
    } catch (failure) {
      if (!onUnauthorized(failure)) setError(failure instanceof Error ? failure.message : "Could not save the office location.");
    } finally {
      setBusy(null);
    }
  }

  async function generateQr() {
    setBusy("qr");
    setError("");
    try {
      const result = await api.getQr(token);
      applyQr(result.qr);
      setNotice("Office QR ready. Print it and place it at the entrance.");
    } catch (failure) {
      if (!onUnauthorized(failure)) setError(failure instanceof Error ? failure.message : "Could not generate the QR.");
    } finally {
      setBusy(null);
    }
  }

  async function rotateQr() {
    setBusy("rotate");
    setError("");
    try {
      const result = await api.rotateQr(token);
      applyQr(result.qr);
      setNotice("New QR generated. The old poster no longer works.");
    } catch (failure) {
      if (!onUnauthorized(failure)) setError(failure instanceof Error ? failure.message : "Could not rotate the QR.");
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  }

  async function disableQr() {
    setBusy("disable");
    setError("");
    try {
      await api.disableQr(token);
      setSite((current) => (current ? { ...current, qr: null } : current));
      setNotice("QR disabled. Attendance can no longer be marked until you generate a new one.");
      onChanged();
    } catch (failure) {
      if (!onUnauthorized(failure)) setError(failure instanceof Error ? failure.message : "Could not disable the QR.");
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  }

  async function download() {
    if (!site?.qr) return;
    const url = await qrDataUrl(site.qr.payload);
    downloadDataUrl(url, `attendance-qr-${site.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`);
  }

  return (
    <>
      <Modal open={open} onClose={onClose} title="Office QR & location" subtitle="Staff must scan this QR inside the geofence to mark attendance." wide
        footer={(<>
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button onClick={saveSite} loading={busy === "save"} disabled={loading}>Save location</Button>
        </>)}
      >
        {loading ? (
          <div className="hr-panel-loading"><Spinner label="Loading office setup" /></div>
        ) : (
          <div className="hr-qr-layout">
            <section className="hr-qr-form">
              {error && <Notice tone="error">{error}</Notice>}
              {notice && <Notice tone="success">{notice}</Notice>}
              <Field label="Office name" required>
                <input className="input" value={form.name} maxLength={80} onChange={(event) => update("name", event.target.value)} />
              </Field>
              <div className="hr-form-grid">
                <Field label="Latitude" required>
                  <input className="input mono" value={form.latitude} inputMode="decimal" placeholder="28.613900" onChange={(event) => update("latitude", event.target.value)} />
                </Field>
                <Field label="Longitude" required>
                  <input className="input mono" value={form.longitude} inputMode="decimal" placeholder="77.209000" onChange={(event) => update("longitude", event.target.value)} />
                </Field>
              </div>
              <Button variant="secondary" size="sm" icon={<LocateFixed size={15} />} loading={locating} onClick={locate}>
                Use this device’s location
              </Button>
              <div className="hr-form-grid">
                <Field label="Geofence radius (m)" hint="25 – 1,000 m">
                  <input className="input mono" type="number" min={25} max={1000} value={form.radiusM} onChange={(event) => update("radiusM", event.target.value)} />
                </Field>
                <Field label="Max GPS error (m)" hint="10 – 200 m, stricter is safer">
                  <input className="input mono" type="number" min={10} max={200} value={form.maxAccuracyM} onChange={(event) => update("maxAccuracyM", event.target.value)} />
                </Field>
              </div>
              <p className="hr-qr-hint">
                Stand at the office entrance and use the device location, then set the fence wide enough to cover the gate and building. A fine fence with poor GPS blocks genuine check-ins.
              </p>
            </section>

            <section className="hr-qr-card">
              <div className="hr-qr-card-head">
                <span className={`badge ${site?.qr ? "badge-success" : "badge-warning"}`}>{site?.qr ? "QR active" : "No active QR"}</span>
                {site?.qr && <span className="muted">Created {formatDateTime(site.qr.createdAt)}</span>}
              </div>
              {site ? (
                site.qr ? (
                  <>
                    <div className="hr-qr-image">
                      {qrImage ? <img src={qrImage} alt={`Office QR for ${site.name}`} /> : <Spinner label="Rendering" />}
                    </div>
                    <div className="hr-qr-actions">
                      <Button icon={<Download size={15} />} onClick={download}>Download</Button>
                      <Button variant="secondary" icon={<RefreshCw size={15} />} loading={busy === "rotate"} onClick={() => setConfirm("rotate")}>Rotate</Button>
                      <Button variant="danger" icon={<ShieldOff size={15} />} onClick={() => setConfirm("disable")}>Disable</Button>
                    </div>
                    <p className="hr-qr-hint"><CheckCircle2 size={14} /> Print this poster. Rotating it invalidates the printed copy.</p>
                  </>
                ) : (
                  <div className="hr-qr-empty">
                    <span className="hr-qr-empty-icon"><QrCode size={26} /></span>
                    <strong>No QR generated yet</strong>
                    <p>Attendance stays locked until an active QR exists for this office.</p>
                    <Button icon={<QrCode size={16} />} loading={busy === "qr"} onClick={generateQr}>Generate QR</Button>
                  </div>
                )
              ) : (
                <div className="hr-qr-empty">
                  <span className="hr-qr-empty-icon"><TriangleAlert size={24} /></span>
                  <strong>Save the office location first</strong>
                  <p>The QR is tied to the geofence, so set the coordinates before generating it.</p>
                </div>
              )}
            </section>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirm === "rotate"}
        onClose={() => setConfirm(null)}
        onConfirm={rotateQr}
        busy={busy === "rotate"}
        title="Rotate the office QR?"
        confirmLabel="Rotate QR"
      >
        <p>The printed poster will stop working immediately. Download and print the new code before you take the old one down.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirm === "disable"}
        onClose={() => setConfirm(null)}
        onConfirm={disableQr}
        busy={busy === "disable"}
        danger
        title="Disable attendance?"
        confirmLabel="Disable QR"
      >
        <p>No employee will be able to check in or out while the QR is disabled. You can generate a new one at any time.</p>
      </ConfirmDialog>
    </>
  );
}
