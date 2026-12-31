"use client";

// LmsLeaderboardTab.tsx — compact ranked list with section filter + pinned self.
import React, { useState } from 'react';
import { Flame, Medal } from 'lucide-react';
import { useLmsLeaderboard } from '@/lms/hooks';
import type { LmsLeaderboardRow } from '@/lms/types';
import { LmsBar, LmsEmpty, LmsPill, LmsSkeleton } from './LmsBits';

function RankRow({ row, highlight = false }: { row: LmsLeaderboardRow; highlight?: boolean }) {
  const medal = row.rank === 1 ? '#d97706' : row.rank === 2 ? '#64748b' : row.rank === 3 ? '#b45309' : '';
  return (
    <div className={`grid grid-cols-[28px_minmax(0,1fr)_56px] items-center gap-2.5 px-3 py-2 ${
      highlight ? 'bg-indigo-500/8' : ''
    }`}>
      <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--bg-input)] text-[10px] font-extrabold text-[var(--text-secondary)]">
        {medal ? <Medal size={13} style={{ color: medal }} /> : row.rank}
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="truncate text-xs font-bold text-[var(--text-primary)]">{row.name}{row.isYou ? ' (You)' : ''}</p>
          {row.streakDays > 0 ? <LmsPill tone="warn"><Flame size={9} /> {row.streakDays}d</LmsPill> : null}
        </div>
        <p className="mt-0.5 text-[10px] text-[var(--text-tertiary)]">
          {row.completedCards}/{row.totalCards} cards · quiz {row.quizAccuracy}% · {row.weeklyCompleted} this week
        </p>
        <LmsBar value={row.percent} className="mt-1 h-1" tone={row.rank === 1 ? 'amber' : 'indigo'} />
      </div>
      <p className="text-right text-sm font-extrabold tabular-nums text-[var(--text-primary)]">{row.percent}%</p>
    </div>
  );
}

export default function LmsLeaderboardTab() {
  const [sectionId, setSectionId] = useState('');
  const query = useLmsLeaderboard(sectionId);
  const data = query.data ?? null;

  if (query.loading && !data) return <div className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] p-4"><LmsSkeleton lines={5} /></div>;
  if (!data?.version || !data.rows.length) {
    return <LmsEmpty title="Leaderboard is warming up" body={!data?.version ? 'Publish an LMS curriculum to start tracking learning progress.' : 'No eligible Sales learners yet.'} />;
  }

  const rest = data.rows.filter((r) => !r.isYou);
  const you = data.you;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-2">
        <div>
          <p className="text-xs font-bold text-[var(--text-primary)]">Learning leaderboard</p>
          <p className="text-[10px] text-[var(--text-tertiary)]">Completion % → cards → quiz accuracy → weekly activity</p>
        </div>
        <select
          value={sectionId} onChange={(e) => setSectionId(e.target.value)}
          aria-label="Leaderboard section"
          className="h-8 rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 text-[11px] font-semibold text-[var(--text-primary)] outline-none"
        >
          <option value="">Overall</option>
          {data.sections.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
        </select>
      </div>

      <div className="overflow-hidden rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)]">
        <div className="hidden grid-cols-[28px_minmax(0,1fr)_56px] gap-2.5 border-b border-[var(--border-card)] px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)] sm:grid">
          <span>#</span><span>Learner</span><span className="text-right">Done</span>
        </div>
        <div className="divide-y divide-[var(--border-card)]">
          {rest.map((row) => <RankRow key={row.userId} row={row} />)}
        </div>
      </div>

      {you ? (
        <div className="sticky bottom-2 z-10 overflow-hidden rounded-lg border border-indigo-500/40 bg-[var(--bg-card)] shadow-md">
          <RankRow row={you} highlight />
        </div>
      ) : (
        <p className="text-center text-[10px] text-[var(--text-tertiary)]">You are viewing this leaderboard outside the ranked Sales learner list.</p>
      )}
    </div>
  );
}
