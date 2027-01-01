"use client";

// LmsShell.tsx — compact Sales Academy surface with a sticky header bar.
// Tabs: Overview · Learn · Progress · Leaderboard · Products.
import React, { useEffect, useRef, useState } from 'react';
import { FileJson, GraduationCap, ListTree, RefreshCw } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { TabBar, type TabBarItem } from '@/components/ui';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { useLmsOutline } from '@/lms/hooks';
import LmsImportStudio from './LmsImportStudio';
import LmsLeaderboardTab from './LmsLeaderboardTab';
import LmsLearnTab from './LmsLearnTab';
import LmsOverviewTab from './LmsOverviewTab';
import LmsModuleManager from './LmsModuleManager';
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
  const [rawTab, setTab] = useLocalStorage<string>('lms_tab', 'overview');
  const [focusCardId, setFocusCardId] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [modulesOpen, setModulesOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const data = outline.data ?? null;
  const activeTab: LmsTab = TABS.some((t) => t.key === rawTab) ? rawTab as LmsTab : 'overview';

  useEffect(() => {
    const root = rootRef.current;
    const bar = barRef.current;
    if (!root || !bar) return;
    const findChrome = (): HTMLElement | null => {
      let node: HTMLElement | null = root;
      while (node && node !== document.body) {
        let sib = node.previousElementSibling as HTMLElement | null;
        while (sib) {
          if (getComputedStyle(sib).position === 'sticky') return sib;
          sib = sib.previousElementSibling as HTMLElement | null;
        }
        node = node.parentElement;
      }
      return null;
    };
    let chrome = findChrome();
    const measure = () => {
      let top = 0;
      if (chrome) {
        const cs = getComputedStyle(chrome);
        const stickyTop = Number.parseFloat(cs.top) || 0;
        top = stickyTop + chrome.getBoundingClientRect().height;
      }
      root.style.setProperty('--lms-sticky-top', `${Math.max(0, Math.round(top))}px`);
      root.style.setProperty('--lms-header-h', `${Math.ceil(bar.getBoundingClientRect().height)}px`);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    if (chrome) ro.observe(chrome);
    window.addEventListener('resize', measure);
    const timer = window.setTimeout(() => { if (!chrome) chrome = findChrome(); measure(); }, 250);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
      window.clearTimeout(timer);
    };
  }, []);

  function openCard(cardId: string) {
    if (!cardId) return;
    setFocusCardId(cardId);
    setTab('learn');
  }

  return (
    <div ref={rootRef} className="relative space-y-3">
      <LmsStyle />

      <div
        ref={barRef}
        className="sticky z-30 -mx-1 mb-3 border-b border-[var(--border-card)]/70 bg-[var(--bg-app)] px-1 py-2"
        style={{ top: 'var(--lms-sticky-top, 0px)' }}
      >
        <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-500">
              <GraduationCap size={15} />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-extrabold tracking-tight text-[var(--text-primary)]">Sales Academy</h2>
              <p className="truncate text-[10px] text-[var(--text-tertiary)]">
                {data?.version ? `${data.version.title} · ${data.version.counts.cards} cards · ${data.version.counts.modules} modules` : 'Learning modules, questionnaires and product knowledge'}
              </p>
            </div>
          </div>

          <div className="order-3 w-full overflow-x-auto lg:order-none lg:w-auto">
            <TabBar
              ariaLabel="Learning Studio sections"
              variant="segmented"
              size="sm"
              items={TABS}
              active={activeTab}
              onChange={(k) => setTab(k)}
              className="w-fit max-w-full"
            />
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {isRoot && data?.version ? (
              <LmsGhostButton onClick={() => setModulesOpen(true)}>
                <ListTree size={11} /> Modules
              </LmsGhostButton>
            ) : null}
            {isRoot ? (
              <LmsPrimaryButton onClick={() => setImportOpen(true)}><FileJson size={12} /> Import JSON</LmsPrimaryButton>
            ) : null}
            <LmsGhostButton onClick={() => outline.refresh()} disabled={outline.loading && !data}>
              <RefreshCw size={11} className={outline.loading ? 'animate-spin' : ''} /> Refresh
            </LmsGhostButton>
          </div>
        </div>
      </div>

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
      ) : activeTab === 'overview' ? (
        <LmsOverviewTab
          outline={data}
          onOpenCard={openCard}
          onOpenLearn={() => setTab('learn')}
          onOpenProgress={() => setTab('progress')}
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
      <LmsModuleManager
        open={modulesOpen && isRoot}
        outline={data}
        onClose={() => setModulesOpen(false)}
        onPublished={() => outline.refresh()}
      />
    </div>
  );
}
