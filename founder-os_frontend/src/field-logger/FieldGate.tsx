"use client";

// field-logger/FieldGate.tsx — the field phone is not a route either.
//
// Same rule as attendance (founder decision 2026-12-10): a paired field phone
// opens the SAME app URL and this gate swaps the dashboard for the logger
// while field mode is on (a localStorage flag set when pairing succeeds).
// Field mode is checked before attendance mode — one browser, one phone role.
import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { isFieldMode, setFieldMode } from "@/field-logger/storage";

const FieldApp = dynamic(
  () => import("@/components/field-logger/FieldApp").then((m) => m.FieldApp),
  { ssr: false },
);

export function FieldGate({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<"pending" | "field" | "dashboard">("pending");

  useEffect(() => { setMode(isFieldMode() ? "field" : "dashboard"); }, []);

  if (mode === "pending") return <div className="min-h-dvh bg-zinc-50 dark:bg-zinc-950" />;
  if (mode === "field") {
    return <FieldApp onExit={() => { setFieldMode(false); setMode("dashboard"); }} />;
  }
  return <>{children}</>;
}
