"use client";

// QuickCapturePanel — Sales → Quick Capture (2026-12-09; was Enquiries).
// The enquiry tracker unchanged, plus "Ready to quote": priced enquiries an
// agent turns into a Quotation (telecalling holders, like the Quotation tab).
import React from "react";
import dynamic from "next/dynamic";
import { useAuth } from "@/auth/AuthContext";
import { canView } from "@/auth/permissions";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { TabBar } from "@/components/ui";

const EnquiryTracker = dynamic(() => import("@/components/EnquiryTracker"), { ssr: false });
const ReadyToQuote = dynamic(() => import("./ReadyToQuote"), { ssr: false });

type Pane = "enquiries" | "ready";

export default function QuickCapturePanel() {
  const { me } = useAuth();
  const canQuote = canView(me, "telecalling");
  const [stored, setPane] = useLocalStorage<Pane>("quick_capture_pane", "enquiries");
  const pane: Pane = canQuote ? stored : "enquiries";

  return (
    <div className="space-y-3">
      {canQuote ? (
        <TabBar<Pane>
          size="sm"
          variant="segmented"
          items={[{ key: "enquiries", label: "Enquiries" }, { key: "ready", label: "Ready to quote" }]}
          active={pane}
          onChange={setPane}
        />
      ) : null}
      {pane === "ready" ? <ReadyToQuote /> : <EnquiryTracker />}
    </div>
  );
}
