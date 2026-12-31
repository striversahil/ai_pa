"use client";

// LmsShell.tsx — compact Sales Academy surface.
// Tabs: Learn · Progress · Leaderboard · Products.
import React, { useState } from 'react';
import { FileJson, GraduationCap, RefreshCw } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { TabBar, type TabBarItem } from '@/components/ui';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { useLmsOutline } from '@/lms/hooks';
import LmsImportStudio from './LmsImportStudio';
import LmsLeaderboardTab from './LmsLeaderboardTab';
import LmsLearnTab from './LmsLearnTab';
import LmsProductsTab from './LmsProductsTab';
import LmsProgressTab from './LmsProgressTab';
import { LmsEmpty, LmsGhostButton, LmsPrimaryButton, LmsSkeleton } from './LmsBits';
import LmsStyle from './LmsStyle';

type LmsTab = 'learn' | 'progress' | 'leaderboard' | 'products';

const TABS: TabBarItem<LmsTab>[] = [
  { key: 'learn', label: 'Learn', icon: '📖' },
  { key: 'progress', label: 'Progress', icon: '📈' },
  { key: 'leaderboard', label: 'Leaderboard', icon: '🏆' },
  { key: 'products', label: 'Products', icon: '📦' },
];

export default function LmsShell() {
  const { me } = useAuth();
  const isRoot = !!me?.isRoot;
  const outline = useLmsOutline();
  const [rawTab, setTab] = useLocalStorage<string>('lms_tab', 'learn');
  const [focusCardId, setFocusCardId] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const data = outline.data ?? null;
  const activeTab: LmsTab = TABS.some((t) => t.key === rawTab) ? rawTab as LmsTab : 'learn';

  function openCard(cardId: string) {
    if (!cardId) return;
    setFocusCardId(cardId);
    setTab('learn');
  }

  return (
    <div className="space-y-3">
      <LmsStyle />

      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-500">
            <GraduationCap size={16} />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-base font-extrabold tracking-tight text-[var(--text-primary)]">Sales Academy</h2>
            <p className="truncate text-[10px] text-[var(--text-tertiary)]">
              {data?.version ? `${data.version.title} · ${data.version.counts.cards} cards · ${data.version.counts.modules} modules` : 'Learning modules, questionnaires and product knowledge'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {isRoot ? (
            <LmsPrimaryButton onClick={() => setImportOpen(true)}><FileJson size={12} /> Import JSON</LmsPrimaryButton>
          ) : null}
          <LmsGhostButton onClick={() => outline.refresh()} disabled={outline.loading && !data}>
            <RefreshCw size={11} className={outline.loading ? 'animate-spin' : ''} /> Refresh
          </LmsGhostButton>
        </div>
      </header>

      <TabBar
        ariaLabel="Learning Studio sections"
        variant="segmented"
        size="sm"
        items={TABS}
        active={activeTab}
        onChange={(k) => setTab(k)}
        className="w-fit max-w-full"
      />

      {outline.error && !data ? (
        <div className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] p-6 text-center">
          <p className="text-sm font-bold text-[var(--text-primary)]">Could not load the academy.</p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">{String((outline.error as any)?.message ?? outline.error)}</p>
          <div className="mt-3 flex justify-center"><LmsGhostButton onClick={() => outline.refresh()}><RefreshCw size={11} /> Retry</LmsGhostButton></div>
        </div>
      ) : outline.loading && !data ? (
        <div className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] p-4"><LmsSkeleton lines={6} /></div>
      ) : activeTab === 'products' ? (
        <LmsProductsTab />
      ) : !data?.version ? (
        <LmsEmpty
          title="No curriculum published yet"
          body={isRoot ? 'Import a JSON course to publish modules, chapters, cards and questionnaires.' : 'Your admin has not published a learning curriculum yet.'}
          action={isRoot ? <LmsPrimaryButton onClick={() => setImportOpen(true)}><FileJson size={12} /> Import JSON</LmsPrimaryButton> : undefined}
        />
      ) : activeTab === 'learn' ? (
        <LmsLearnTab outline={data} focusCardId={focusCardId} onRefreshOutline={() => outline.refresh()} />
      ) : activeTab === 'progress' ? (
        <LmsProgressTab outline={data} />
      ) : activeTab === 'leaderboard' ? (
        <LmsLeaderboardTab />
      ) : null}

      <LmsImportStudio
        open={importOpen && isRoot}
        onClose={() => setImportOpen(false)}
        onPublished={() => outline.refresh()}
      />
    </div>
  );
}
