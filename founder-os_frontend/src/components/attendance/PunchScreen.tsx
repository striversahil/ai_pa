"use client";

// components/attendance/PunchScreen.tsx — today's card on the paired phone.
//
// One action (Check in / Check out). It scans the office QR, reads a fresh
// high-accuracy fix, refuses locally when the fix cannot pass, then lets the
// server make the final call.
import { useEffect, useRef, useState } from "react";
import { Badge, Button, ConfirmDialog } from "@/components/ui";
import { fmtIstTime } from "@/lib/format";
import { currentFix } from "@/attendance/geo";
import { startQrScanner } from "@/attendance/qr";
import { newPunchId, parseQrPayload, punchMessage } from "@/attendance/punch";
import * as api from "@/attendance/api";
import type { StoredDevice } from "@/attendance/storage";
import type { DeviceMe } from "@/attendance/types";
import { OverlayPortal, OVERLAY_Z } from "@/components/ui/Overlay";

export function PunchScreen({
  device, me, error, onPunched, onUnpaired, onExit,
}: {
  device: StoredDevice;
  me: DeviceMe | null;
  error: string | null;
  onPunched: () => void;
  onUnpaired: () => void;
  /** Leave device mode — the same URL shows the dashboard again. */
  onExit?: () => void;
}) {
  const [mode, setMode] = useState<"idle" | "scan">("idle");
  const [status, setStatus] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [unpairOpen, setUnpairOpen] = useState(false);

  const today = me?.today;
  const kind = today?.punchedIn ? "out" : "in";
  const done = kind === "in" ? today?.punchedIn : today?.punchedOut;

  return (
    <div className="mx-auto flex min-h-screen max-w-sm flex-col gap-4 bg-zinc-50 p-5 dark:bg-zinc-950">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Attendance</p>
          <h1 className="truncate text-lg font-bold text-zinc-900 dark:text-white">{me?.member.name ?? device.memberName}</h1>
          {today?.shift && <p className="text-xs text-zinc-500">Shift {today.shift.startTime}–{today.shift.endTime} IST</p>}
        </div>
        <Badge tone="success">Paired</Badge>
      </header>

      <div className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="grid grid-cols-2 gap-3 text-center">
          <TimeCell label="Checked in" value={today?.inTime ?? null} />
          <TimeCell label="Checked out" value={today?.outTime ?? null} />
        </div>
        {today?.status && <p className="mt-3 text-center text-xs text-zinc-500">Status: <b className="uppercase">{today.status.replace("_", " ")}</b></p>}
        {today?.lateMinutes ? <p className="text-center text-xs font-semibold text-amber-600">{today.lateMinutes} min late</p> : null}
        <div className="mt-4">
          <Button
            className="w-full"
            onClick={() => { setFailure(null); setStatus(null); setMode("scan"); }}
            disabled={!me || done}
          >
            {done ? (kind === "in" ? "Already checked in" : "Already checked out") : kind === "in" ? "Check in" : "Check out"}
          </Button>
        </div>
        {status && <p className="mt-3 text-center text-sm font-semibold text-emerald-600 dark:text-emerald-400">{status}</p>}
        {(failure || error) && <p className="mt-3 text-center text-sm font-semibold text-rose-600 dark:text-rose-400">{failure || error}</p>}
      </div>

      <p className="text-center text-[11px] leading-relaxed text-zinc-500">
        Checking in needs the office QR at the entrance <b>and</b> your location inside the office.
        Keep location on.
      </p>

      <div className="mt-auto flex flex-col gap-2">
        <button type="button" onClick={() => setUnpairOpen(true)} className="text-center text-xs text-zinc-500 underline">
          Unpair this phone
        </button>
        {onExit && (
          <button type="button" onClick={onExit} className="text-center text-xs text-zinc-500 underline">
            Exit attendance mode
          </button>
        )}
      </div>

      {mode === "scan" && (
        <ScanSheet
          token={device.token}
          kind={kind}
          onClose={() => setMode("idle")}
          onDone={(message) => { setMode("idle"); setStatus(message); onPunched(); }}
          onFail={(message) => { setMode("idle"); setFailure(message); }}
        />
      )}

      <ConfirmDialog
        open={unpairOpen}
        title="Unpair this phone?"
        confirmLabel="Unpair"
        onCancel={() => setUnpairOpen(false)}
        onConfirm={() => { setUnpairOpen(false); void api.unpairDevice(device.token).catch(() => undefined).finally(onUnpaired); }}
        message="You will need a new code from HR to check in from this phone again."
      />
    </div>
  );
}

function TimeCell({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="rounded-xl bg-zinc-100 py-2 dark:bg-zinc-800">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">{label}</p>
      <p className="font-mono text-xl font-bold text-zinc-900 dark:text-white">{value || "--:--"}</p>
    </div>
  );
}

function ScanSheet({
  token, kind, onClose, onDone, onFail,
}: {
  token: string;
  kind: "in" | "out";
  onClose: () => void;
  onDone: (message: string) => void;
  onFail: (message: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [step, setStep] = useState<"camera" | "locating" | "sending">("camera");
  const stopRef = useRef<() => void>(() => undefined);
  const punchedRef = useRef(false);

  const punch = async (qr: string) => {
    if (punchedRef.current) return;
    punchedRef.current = true;
    if (!parseQrPayload(qr)) { setStep("camera"); punchedRef.current = false; onFail(punchMessage("bad_qr")); return; }
    setStep("locating");
    try {
      const fix = await currentFix();
      setStep("sending");
      const out = await api.sendPunch(token, {
        punchId: newPunchId(), kind, qr,
        latitude: fix.latitude, longitude: fix.longitude, accuracyM: fix.accuracyM, capturedAt: fix.capturedAt,
      });
      onDone(out.replay ? `Already recorded at ${out.time ?? ""}` : `Checked ${out.kind} at ${out.time ?? ""}`);
    } catch (e: any) {
      punchedRef.current = false;
      setStep("camera");
      onFail(e?.message ?? "Attendance could not be verified.");
    }
  };

  useEffect(() => {
    let cancelled = false;
    const video = videoRef.current;
    if (!video) return;
    void startQrScanner(video, (value) => { void punch(value); }, (err) => { if (!cancelled) onFail(err.message); }).then((stop) => {
      if (cancelled) stop(); else stopRef.current = stop;
    });
    return () => { cancelled = true; stopRef.current(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <OverlayPortal>
    <div className={`fixed inset-0 ${OVERLAY_Z} flex flex-col bg-black/90 p-4 text-white`}>
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col gap-3">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold">Scan the office QR</p>
          <button type="button" onClick={onClose} className="rounded-lg px-2 py-1 text-sm text-white/70">Cancel</button>
        </div>
        <div className="relative flex-1 overflow-hidden rounded-2xl bg-black">
          <video ref={videoRef} className="h-full w-full object-cover" playsInline muted />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-48 w-48 rounded-2xl border-2 border-white/80" />
          </div>
        </div>
        <p className="text-center text-xs text-white/70">
          {step === "camera" && "Point the camera at the QR at the office entrance."}
          {step === "locating" && "Reading your location…"}
          {step === "sending" && "Sending…"}
        </p>
      </div>
    </div>
    </OverlayPortal>
  );
}
