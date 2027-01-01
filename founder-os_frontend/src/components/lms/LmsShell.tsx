"use client";

// LmsShell.tsx — Sales Academy full-screen workspace dialog.
// Opens over Sales like the AP Flow builder (<Modal full>); tabs:
// Overview · Learn · Progress · Leaderboard · Products.
import React, { useState } from 'react';
import { FileJson, GraduationCap, ListTree, RefreshCw } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { Modal, TabBar, type TabBarItem } from '@/components/ui';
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

export default function LmsShell({ onClose }: { onClose: () => void }) {
  const { me } = useAuth();
  const isRoot = !!me?.isRoot;
  const outline = useLmsOutline();
  const [rawTab, setTab] = useLocalStorage<string>('lms_tab', 'overview');
  const [focusCardId, setFocusCardId] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [modulesOpen, setModulesOpen] = useState(false);
  const data = outline.data ?? null;
  const activeTab: LmsTab = TABS.some((t) => t.key === rawTab) ? rawTab as LmsTab : 'overview';
  const subtitle = data?.version
    ? `${data.version.title} · ${data.version.counts.cards} cards · ${data.version.counts.modules} modules`
    : 'Learning modules, questionnaires and product knowledge';

  function openCard(cardId: string) {
    if (!cardId) return;
    setFocusCardId(cardId);
    setTab('learn');
  }

  const stateWrap = (body: React.ReactNode) => (
    <div className="lms-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6">{body}</div>
    </div>
  );

  return (
    <Modal
      full
      title={<span className="inline-flex items-center gap-2"><GraduationCap size={16} className="text-indigo-500" /> Sales Academy</span>}
      subtitle={subtitle}
      onClose={onClose}
      bodyClassName="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg-app)]"
    >
      <LmsStyle />

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border-card)] bg-[var(--bg-card)] px-4 py-2.5 sm:px-5 lg:flex-nowrap">
        <div className="order-2 w-full overflow-x-auto lg:order-none lg:w-auto">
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

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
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

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {outline.error && !data ? (
          stateWrap(
            <div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-7 text-center">
              <p className="text-sm font-bold text-[var(--text-primary)]">Could not load the academy.</p>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">{String((outline.error as any)?.message ?? outline.error)}</p>
              <div className="mt-3 flex justify-center"><LmsGhostButton onClick={() => outline.refresh()}><RefreshCw size={11} /> Retry</LmsGhostButton></div>
            </div>,
          )
        ) : outline.loading && !data ? (
          stateWrap(<div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-5"><LmsSkeleton lines={7} /></div>)
        ) : activeTab === 'products' ? (
          <div className="lms-scroll min-h-0 flex-1 overflow-y-auto">
            <div className="px-4 py-4 sm:px-6 sm:py-5"><LmsProductsTab /></div>
          </div>
        ) : !data?.version ? (
          stateWrap(
            <LmsEmpty
              title="No curriculum published yet"
              body={isRoot ? 'Import a JSON course to publish modules, chapters, cards and questionnaires.' : 'Your admin has not published a learning curriculum yet.'}
              action={isRoot ? <LmsPrimaryButton onClick={() => setImportOpen(true)}><FileJson size={12} /> Import JSON</LmsPrimaryButton> : undefined}
            />,
          )
        ) : activeTab === 'overview' ? (
          stateWrap(
            <LmsOverviewTab
              outline={data}
              onOpenCard={openCard}
              onOpenLearn={() => setTab('learn')}
              onOpenProgress={() => setTab('progress')}
            />,
          )
        ) : activeTab === 'learn' ? (
          <div className="flex min-h-0 flex-1 flex-col px-4 py-3 sm:px-5">
            <LmsLearnTab outline={data} focusCardId={focusCardId} onRefreshOutline={() => outline.refresh()} />
          </div>
        ) : activeTab === 'progress' ? (
          stateWrap(<LmsProgressTab outline={data} />)
        ) : activeTab === 'leaderboard' ? (
          stateWrap(<LmsLeaderboardTab />)
        ) : null}
      </div>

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
    </Modal>
  );
}
