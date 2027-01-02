"use client";

// components/ops-console/OpsConsole.tsx — the Notification & Task Admin
// Management console (OPERATIONS_PLATFORM_PLAN.md §12).
//
// Three surfaces over ONE store: the grouped unclassified queue (classify once),
// the coverage ledger + KPI (what is decided), and the rules + effects (what the
// dispatcher will do). Management-only — it authors cross-department coverage.
import React, { useState } from "react";
import { TabBar } from "@/components/ui";
import type { ClassifyTarget } from "@/ops/types";
import { UnclassifiedTab } from "./UnclassifiedTab";
import { CoverageTab } from "./CoverageTab";
import { RulesTab } from "./RulesTab";
import { WorkTab } from "./WorkTab";
import { SourcingPreview } from "./SourcingPreview";
import { ClassifyDrawer } from "./ClassifyDrawer";

type Tab = "pilot" | "unclassified" | "work" | "coverage" | "rules";

const TABS: { key: Tab; label: string }[] = [
  { key: "unclassified", label: "Unclassified events" },
  { key: "work", label: "Open tasks" },
  { key: "coverage", label: "Coverage" },
  { key: "pilot", label: "Sourcing preview" },
  { key: "rules", label: "Rules" },
];

export function OpsConsole({embedded=false}:{embedded?:boolean}={}) {
  const [tab, setTab] = useState<Tab>("unclassified");
  const [target, setTarget] = useState<ClassifyTarget | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  return (
    <div className="space-y-4">
      {!embedded&&<header className="space-y-1">
        <h1 className="font-heading text-xl font-bold tracking-tight text-[var(--text-primary)]">
          Ops Console
        </h1>
        <p className="max-w-3xl text-[11px] leading-relaxed text-[var(--text-secondary)]">
          Review recorded activity in order. Use Needs a decision to classify eligible business events.
          Database observations stay in the history and never send reminders or create tasks.
          {' '}<a className="text-indigo-500" href="/workflows">Manage task SLAs and migrate rules in Workflow Automation →</a>
        </p>
      </header>}

      <TabBar items={TABS} active={tab} onChange={setTab} ariaLabel="Admin management tabs" />

      {tab === "pilot" ? <SourcingPreview /> : tab === "unclassified" ? (
        <UnclassifiedTab key={reloadKey} onClassify={setTarget} />
      ) : tab === "work" ? (
        <WorkTab />
      ) : tab === "coverage" ? (
        <CoverageTab key={reloadKey} />
      ) : (
        <RulesTab />
      )}

      {target ? (
        <ClassifyDrawer
          target={target}
          onClose={() => setTarget(null)}
          onSaved={() => setReloadKey((n) => n + 1)}
        />
      ) : null}
    </div>
  );
}
