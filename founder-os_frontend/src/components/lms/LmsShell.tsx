"use client";

// LmsShell.tsx — Sales Academy surface: Overview · Learn · Progress ·
// Leaderboard · Products, plus root-only JSON import.
import React, { useState } from 'react';
import { BookOpen, FileJson, GraduationCap, RefreshCw } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { TabBar, type TabBarItem } from '@/components/ui';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { useLmsOutline } from '@/lms/hooks';
import LmsImportStudio from './LmsImportStudio';
import LmsLeaderboardTab from './LmsLeaderboardTab';
import LmsLearnTab from './LmsLearnTab';
import LmsOverviewTab from './LmsOverviewTab';
import LmsProductsTab from './LmsProductsTab';
import LmsProgressTab from './LmsProgressTab';
import { LmsEmpty, LmsGhostButton, LmsPrimaryButton, LmsSkeleton } from './LmsBits';
import LmsStyle from './LmsStyle';

type LmsTab = 'overview' | 'learn' | 'progress' | 'leaderboard' | 'products';

const TABS: TabBarItem<LmsTab>[] = [
  { key: 'overview', label: 'Overview', icon: '✦' },
  { key: 'learn', label: 'Learn', icon: '📖' },
  { key: 'progress', label: 'Progress', icon: '📈' },
  { key: 'leaderboard', label: 'Leaderboard', icon: '🏆' },
  { key: 'products', label: 'Products', icon: '📦' },
];

export default function LmsShell() {
  const { me } = useAuth();
  const isRoot = !!me?.isRoot;
  const outline = useLmsOutline();
  const [tab, setTab] = useLocalStorage<LmsTab>('lms_tab', 'overview');
  const [focusCardId, setFocusCardId] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const data = outline.data ?? null;
  const activeTab: LmsTab = TABS.some((t) => t.key === tab) ? tab : 'overview';

  function openCard(cardId: string) {
    if (!cardId) return;
    setFocusCardId(cardId);
    setTab('learn');
  }
  function openTab(next: 'leaderboard' | 'progress') {
    setTab(next);
  }

  return (
    <div className="lms-shell">
      <LmsStyle />
      <div className="lms-aurora" aria-hidden="true" />

      <header className="relative mb-3 flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[.2em] text-[var(--lms-accent)]">
            <GraduationCap size={13} /> Sales Academy
          </p>
          <h2 className="mt-0.5 text-xl font-black tracking-[-.025em] sm:text-2xl">Learning Studio</h2>
          <p className="text-[11px] text-[var(--lms-muted)]">
            {data?.version ? `${data.version.title} · ${data.version.counts.cards} cards · ${data.version.counts.modules} modules` : 'Modules, cards, questionnaires and product knowledge in one place.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isRoot ? (
            <LmsPrimaryButton onClick={() => setImportOpen(true)}><FileJson size={13} /> Import JSON</LmsPrimaryButton>
          ) : null}
          <LmsGhostButton onClick={() => outline.refresh()} disabled={outline.loading && !data}>
            <RefreshCw size={12} className={outline.loading ? 'animate-spin' : ''} /> Refresh
          </LmsGhostButton>
        </div>
      </header>

      <div className="relative mb-4 rounded-2xl border border-[var(--lms-line)] bg-[var(--lms-bg-2)]/55 p-1">
        <TabBar
          ariaLabel="Learning Studio sections"
          variant="segmented"
          items={TABS}
          active={activeTab}
          onChange={(k) => setTab(k)}
          className="w-fit max-w-full"
        />
      </div>

      {outline.error && !data ? (
        <div className="lms-surface rounded-3xl p-8 text-center">
          <p className="text-sm font-bold">Could not load the academy.</p>
          <p className="mt-1 text-xs text-[var(--lms-muted)]">{String((outline.error as any)?.message ?? outline.error)}</p>
          <div className="mt-3 flex justify-center"><LmsGhostButton onClick={() => outline.refresh()}><RefreshCw size={12} /> Retry</LmsGhostButton></div>
        </div>
      ) : outline.loading && !data ? (
        <div className="lms-surface rounded-3xl p-5"><LmsSkeleton lines={7} /></div>
      ) : activeTab === 'products' ? (
        <LmsProductsTab />
      ) : !data?.version ? (
        <LmsEmpty
          title="The academy is ready for its first curriculum"
          body={isRoot ? 'Import a JSON course to publish modules, chapters, cards and questionnaires.' : 'Your admin has not published a learning curriculum yet. Check back soon.'}
          action={isRoot ? <LmsPrimaryButton onClick={() => setImportOpen(true)}><FileJson size={13} /> Import JSON</LmsPrimaryButton> : undefined}
        />
      ) : activeTab === 'overview' ? (
        <LmsOverviewTab
          outline={data}
          onOpenCard={openCard}
          onOpenTab={openTab}
          isRoot={isRoot}
          onOpenImport={() => setImportOpen(true)}
        />
      ) : activeTab === 'learn' ? (
        <LmsLearnTab outline={data} focusCardId={focusCardId} onRefreshOutline={() => outline.refresh()} />
      ) : activeTab === 'progress' ? (
        <LmsProgressTab outline={data} />
      ) : activeTab === 'leaderboard' ? (
        <LmsLeaderboardTab />
      ) : null}

      <footer className="relative mt-5 flex flex-wrap items-center justify-between gap-2 px-1 text-[10px] text-[var(--lms-muted)]">
        <span className="inline-flex items-center gap-1.5"><BookOpen size={11} /> Learn at your pace · progress is saved automatically</span>
        <span>{data?.version ? `Version ${data.version.id.slice(0, 8)}` : ''}</span>
      </footer>

      <LmsImportStudio
        open={importOpen && isRoot}
        onClose={() => setImportOpen(false)}
        onPublished={() => outline.refresh()}
      />
    </div>
  );
}
