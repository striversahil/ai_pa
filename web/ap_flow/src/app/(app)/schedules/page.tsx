import type { Metadata } from "next";
import { SchedulesWorkspace } from "@/components/scheduler/schedules-workspace";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Schedules — ap_flow" };

export default function SchedulesPage() {
  return <SchedulesWorkspace />;
}
