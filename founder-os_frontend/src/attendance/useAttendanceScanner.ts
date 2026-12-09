"use client";

// attendance/useAttendanceScanner.ts — HR-side data for the Office QR and
// Devices sub-tabs. Live via the human-resources event (HR edits + punches
// both broadcast it), with a slow poll as the safety net.
import { useCallback, useEffect, useState } from "react";
import { useLiveDashboard } from "@/hooks/useLiveData";
import * as api from "./api";
import type { AttendanceDeviceRow, AttendanceSite, OfficeQr, PairingCode } from "./types";

interface ScannerPayload {
  site: AttendanceSite | null;
  qr: OfficeQr | null;
  codes: PairingCode[];
  devices: AttendanceDeviceRow[];
}

async function loadScanner(): Promise<ScannerPayload> {
  const [site, codes, devices] = await Promise.all([api.getSite(), api.listPairingCodes(), api.listDevices()]);
  return { site: site.site, qr: site.qr, codes, devices };
}

export function useAttendanceScanner() {
  const live = useLiveDashboard<ScannerPayload>(loadScanner, { events: ["human-resources"], pollMs: 60000 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await live.refresh();
    } catch (e: any) {
      setError(e?.message ?? "Request failed");
    } finally {
      setBusy(false);
    }
  }, [live]);

  return {
    site: live.data?.site ?? null,
    qr: live.data?.qr ?? null,
    codes: live.data?.codes ?? [],
    devices: live.data?.devices ?? [],
    loading: live.loading,
    busy,
    error,
    refresh: live.refresh,
    saveSite: (input: Partial<AttendanceSite>) => run(() => api.saveSite(input)),
    rotateQr: () => run(() => api.rotateQr()),
    createCode: async (memberId: string) => {
      setError(null);
      let out;
      try {
        out = await api.createPairingCode(memberId);
      } catch (e: any) {
        setError(e?.message ?? "Could not create the code");
        throw e;
      }
      return out;
    },
    cancelCode: (id: string) => run(() => api.cancelPairingCode(id)),
    revokeDevice: (id: string) => run(() => api.revokeDevice(id)),
  };
}
