"use client";

import React from "react";
import { TabBar, type TabBarItem } from "./TabBar";

/**
 * SectionTabs — the shared "one dashboard, several panels" shell used by the
 * Sales, Procurement and Management workspaces: a page header, then a sticky
 * full-bleed segmented tab strip, then the active panel.
 *
 * The sticky strip rides an OPAQUE background so a scrolled panel never peeks
 * through the padding (a translucent bar leaked the board underneath). One
 * implementation so every multi-panel workspace reads the same.
 */
export function SectionTabs<T extends string>({
  title,
  subtitle,
  tabs,
  active,
  onChange,
  children,
}: {
  title: string;
  subtitle?: string;
  tabs: TabBarItem<T>[];
  active: T;
  onChange: (key: T) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-[var(--text-primary)]">{title}</h1>
          {subtitle ? <p className="mt-1 text-xs text-[var(--text-secondary)]">{subtitle}</p> : null}
        </div>
      </header>

      <div className="sticky top-[57px] z-20 -mx-4 border-b border-[var(--border-card)]/70 bg-[var(--bg-app)] px-4 py-2.5 md:top-0 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
        <div className="flex min-w-0 justify-start">
          <TabBar
            ariaLabel={`${title} sections`}
            variant="segmented"
            items={tabs}
            active={active}
            onChange={onChange}
            className="w-fit max-w-full"
          />
        </div>
      </div>

      <div>{children}</div>
    </div>
  );
}

export default SectionTabs;
