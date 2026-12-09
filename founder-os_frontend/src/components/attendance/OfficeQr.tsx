"use client";

// components/attendance/OfficeQr.tsx — the office location and the code the
// employee scans. Both live in HR → Attendance: there is no other dashboard.
import { useEffect, useRef, useState } from "react";
import { Badge, Button, Card, CardHeader, ConfirmDialog } from "@/components/ui";
import { currentFix } from "@/attendance/geo";
import { useAttendanceScanner } from "@/attendance/useAttendanceScanner";
import { qrSvg } from "@/attendance/qr";

export function OfficeQr() {
  const scanner = useAttendanceScanner();
  const { site, qr } = scanner;
  const [form, setForm] = useState({ name: "Office", latitude: "", longitude: "", radiusM: "150", maxAccuracyM: "60" });
  const [locating, setLocating] = useState(false);
  const [rotateOpen, setRotateOpen] = useState(false);
  const seeded = useRef(false);

  useEffect(() => {
    if (seeded.current || !site) return;
    seeded.current = true;
    setForm({
      name: site.name, latitude: String(site.latitude), longitude: String(site.longitude),
      radiusM: String(site.radiusM), maxAccuracyM: String(site.maxAccuracyM),
    });
  }, [site]);

  const useHere = async () => {
    setLocating(true);
    try {
      const fix = await currentFix();
      setForm((f) => ({ ...f, latitude: fix.latitude.toFixed(6), longitude: fix.longitude.toFixed(6) }));
    } catch { /* the operator can type the pin */ }
    finally { setLocating(false); }
  };

  const save = () => {
    void scanner.saveSite({
      name: form.name, latitude: Number(form.latitude), longitude: Number(form.longitude),
      radiusM: Number(form.radiusM), maxAccuracyM: Number(form.maxAccuracyM),
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader
          title="Office location"
          subtitle="Check-in is only accepted inside this circle."
          action={site ? <Badge tone="success">Set</Badge> : <Badge tone="warning">Not set</Badge>}
        />
        <div className="space-y-3 p-4">
          <label className="block text-xs font-semibold text-zinc-500">
            Label
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-800 dark:bg-zinc-950"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-semibold text-zinc-500">
              Latitude
              <input value={form.latitude} onChange={(e) => setForm({ ...form, latitude: e.target.value })} inputMode="decimal" className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm tabular-nums dark:border-zinc-800 dark:bg-zinc-950" />
            </label>
            <label className="block text-xs font-semibold text-zinc-500">
              Longitude
              <input value={form.longitude} onChange={(e) => setForm({ ...form, longitude: e.target.value })} inputMode="decimal" className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm tabular-nums dark:border-zinc-800 dark:bg-zinc-950" />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-semibold text-zinc-500">
              Radius (m)
              <input value={form.radiusM} onChange={(e) => setForm({ ...form, radiusM: e.target.value })} inputMode="numeric" className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm tabular-nums dark:border-zinc-800 dark:bg-zinc-950" />
            </label>
            <label className="block text-xs font-semibold text-zinc-500">
              Max GPS error (m)
              <input value={form.maxAccuracyM} onChange={(e) => setForm({ ...form, maxAccuracyM: e.target.value })} inputMode="numeric" className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm tabular-nums dark:border-zinc-800 dark:bg-zinc-950" />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => void useHere()} disabled={locating}>{locating ? "Locating…" : "Use my current location"}</Button>
            <Button onClick={save} disabled={scanner.busy || !form.latitude || !form.longitude}>{site ? "Update location" : "Save location"}</Button>
          </div>
          {scanner.error && <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{scanner.error}</p>}
          <p className="text-[11px] text-zinc-500">
            A check-in needs the QR below <b>and</b> a fresh location fix inside {form.radiusM || "150"} m whose
            GPS error is at most {form.maxAccuracyM || "60"} m.
          </p>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Office QR"
          subtitle="Print it and stick it at the entrance."
          action={<Button variant="secondary" onClick={() => setRotateOpen(true)} disabled={!site || scanner.busy}>Refresh code</Button>}
        />
        <div className="flex flex-col items-center gap-3 p-4">
          {qr ? <QrImage payload={qr.payload} /> : <p className="py-10 text-xs text-zinc-500">Set the office location first.</p>}
          {qr && (
            <>
              <code className="max-w-full break-all rounded bg-zinc-100 px-2 py-1 text-[10px] text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">{qr.payload}</code>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => void navigator.clipboard?.writeText(qr.payload)}>Copy</Button>
                <Button variant="secondary" onClick={() => window.print()}>Print</Button>
              </div>
            </>
          )}
        </div>
      </Card>

      <ConfirmDialog
        open={rotateOpen}
        danger
        busy={scanner.busy}
        title="Refresh the office QR?"
        confirmLabel="Refresh code"
        onCancel={() => setRotateOpen(false)}
        onConfirm={() => { setRotateOpen(false); void scanner.rotateQr(); }}
        message="The printed code stops working immediately. Print the new one and replace the old poster."
      />
    </div>
  );
}

function QrImage({ payload, size = 220 }: { payload: string; size?: number }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    let live = true;
    qrSvg(payload, size).then((out) => { if (live) setSvg(out); }).catch(() => undefined);
    return () => { live = false; };
  }, [payload, size]);
  return (
    <div
      className="rounded-xl bg-white p-3 shadow-sm"
      style={{ width: size + 24, minHeight: size + 24 }}
      // Local SVG rendered by `qrcode` from our own payload — never user markup.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
