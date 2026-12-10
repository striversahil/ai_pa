"use client";

// components/attendance/AttendanceDevice.tsx — the employee's PHONE (device mode).
//
// Rendered by DeviceGate on the SAME dashboard URL — not a /device page and not
// a second app (founder decision 2026-12-10): no account login, the device token
// is the credential. Pairing comes from HR → Attendance → Devices (6 NUMERIC digits
// — the keypad here never accepts a letter), punching needs the office QR *and*
// a fresh GPS fix inside the geofence.
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { deviceLabel } from "@/attendance/device";
import { clearDevice, readDevice, saveDevice, type StoredDevice } from "@/attendance/storage";
import * as api from "@/attendance/api";
import type { DeviceMe } from "@/attendance/types";
import { PunchScreen } from "./PunchScreen";

export function AttendanceDevice({ onExit }: { onExit?: () => void }) {
  const [device, setDevice] = useState<StoredDevice | null>(() => readDevice());
  const [me, setMe] = useState<DeviceMe | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (token: string) => {
    try {
      setMe(await api.getDeviceMe(token));
      setError(null);
    } catch (e: any) {
      const message = String(e?.message ?? "");
      if (/pair this device again/i.test(message)) {
        clearDevice();
        setDevice(null);
      }
      setError(message || "Could not reach the server");
    }
  }, []);

  useEffect(() => { if (device?.token) void load(device.token); }, [device?.token, load]);

  if (!device) return <PairOnDevice onExit={onExit} onPaired={(d) => { saveDevice(d); setDevice(d); }} />;

  return (
    <PunchScreen
      device={device}
      me={me}
      error={error}
      onPunched={() => void load(device.token)}
      onUnpaired={() => { clearDevice(); setDevice(null); setMe(null); }}
      onExit={onExit}
    />
  );
}

/** Digits only, 6 max — HR issues a numeric code, so a letter never lands here. */
function onlyDigits(raw: string): string {
  return raw.replace(/\D+/g, "").slice(0, 6);
}

function PairOnDevice({ onPaired, onExit }: { onPaired: (d: StoredDevice) => void; onExit?: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await api.pairDevice({ code: onlyDigits(code), label: deviceLabel(), platform: navigator.platform || "web" });
      onPaired({
        token: out.token, deviceId: out.device.id, memberId: out.member.id,
        memberName: out.member.name, label: out.device.label,
        pairedAt: new Date().toISOString(),
      });
    } catch (e: any) {
      setError(e?.message ?? "Pairing failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 bg-zinc-50 p-6 dark:bg-zinc-950">
      <div>
        <h1 className="text-xl font-bold text-zinc-900 dark:text-white">Pair this phone</h1>
        <p className="mt-1 text-sm text-zinc-500">Ask HR for a 6-digit code from HR → Attendance → Devices.</p>
      </div>
      <input
        value={code}
        onChange={(e) => setCode(onlyDigits(e.target.value))}
        onPaste={(e) => { e.preventDefault(); setCode(onlyDigits(code + e.clipboardData.getData("text"))); }}
        onKeyDown={(e) => { if (e.key.length === 1 && !/[0-9]/.test(e.key)) e.preventDefault(); }}
        type="tel"
        inputMode="numeric"
        pattern="[0-9]*"
        maxLength={6}
        autoComplete="one-time-code"
        aria-label="6-digit pairing code"
        placeholder="123456"
        className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-center font-mono text-2xl tracking-[0.4em] text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
      />
      {error && <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">{error}</p>}
      <Button onClick={() => void submit()} disabled={busy || code.length !== 6}>{busy ? "Pairing…" : "Pair this phone"}</Button>
      {onExit && (
        <button type="button" onClick={onExit} className="text-center text-xs text-zinc-500 underline">
          Back to the dashboard
        </button>
      )}
    </div>
  );
}
