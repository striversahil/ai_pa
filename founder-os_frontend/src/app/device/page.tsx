"use client";

// /device — mounts the phone's attendance surface. The dashboard header, nav
// and Google session never load here: a paired phone carries its own token.
import dynamic from "next/dynamic";

const AttendanceDevice = dynamic(
  () => import("@/components/attendance/AttendanceDevice").then((m) => m.AttendanceDevice),
  { ssr: false },
);

export default function DevicePage() {
  return <AttendanceDevice />;
}
