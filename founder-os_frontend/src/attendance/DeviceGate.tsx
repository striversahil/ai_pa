"use client";

// attendance/DeviceGate.tsx — the phone's punch surface is NOT a route.
//
// Founder decision 2026-12-10: attendance gets no second dashboard and no
// /device page. A paired phone opens the SAME app URL; this gate swaps the
// dashboard for the punch screen while device mode is on (a localStorage
// flag set when pairing succeeds and cleared by "Exit attendance mode").
// A browser without the flag is the normal dashboard, untouched — the HR
// console and the employee's punch screen are one app, one URL.
import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { isDeviceMode, setDeviceMode } from "@/attendance/storage";

const AttendanceDevice = dynamic(
  () => import("@/components/attendance/AttendanceDevice").then((m) => m.AttendanceDevice),
  { ssr: false },
);

export function DeviceGate({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<"pending" | "device" | "dashboard">("pending");

  useEffect(() => { setMode(isDeviceMode() ? "device" : "dashboard"); }, []);

  if (mode === "pending") return <div className="min-h-dvh bg-zinc-50 dark:bg-zinc-950" />;
  if (mode === "device") {
    return <AttendanceDevice onExit={() => { setDeviceMode(false); setMode("dashboard"); }} />;
  }
  return <>{children}</>;
}
