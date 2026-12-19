"use client";

// Utility — shared office housekeeping: a contact directory (name, purpose,
// phone) and a daily cleaning checklist whose ticks reset every day.
import React, { useState } from "react";
import { TabBar } from "../ui/TabBar";
import ContactDetailsPanel from "./ContactDetailsPanel";
import CleaningChecklistPanel from "./CleaningChecklistPanel";

type UtilityTabKey = "contacts" | "cleaning";

export default function UtilityTab({ canManage }: { canManage: boolean }) {
  const [tab, setTab] = useState<UtilityTabKey>("contacts");
  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-lg font-bold">Utility</h3>
        <p className="mt-0.5 text-sm text-zinc-500">Important office contacts and the daily cleaning checklist.</p>
      </div>
      <TabBar
        items={[
          { key: "contacts", label: "Contact details" },
          { key: "cleaning", label: "Cleaning checklist" },
        ]}
        active={tab}
        onChange={setTab}
        variant="segmented"
        size="sm"
        ariaLabel="Utility sections"
      />
      {tab === "contacts" ? <ContactDetailsPanel canManage={canManage} /> : <CleaningChecklistPanel canManage={canManage} />}
    </div>
  );
}
