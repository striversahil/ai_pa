"use client";

// LmsLeaderboardTab.tsx — team ranking with podium, filters and pinned self row.
import React, { useState } from 'react';
import { Crown, Flame, Medal, Sparkles } from 'lucide-react';
import { useLmsLeaderboard } from '@/lms/hooks';
import type { LmsLeaderboardRow } from '@/lms/types';
import { LmsEmpty, LmsPill, LmsProgressRing, LmsSkeleton } from './LmsBits';

const MEDAL_COLORS = ['#f59e0b', '#94a3b8', '#c47a4a'];

function RankRow({ row }: { row: LmsLeaderboardRow }) {
  return (
    <div className={`lms-card flex items-center gap-3 rounded-2xl border px-3 py-2.5 ${
      row.isYou ? 'border-[var(--lms-accent)]/55 bg-[color-mix(in_srgb,var(--lms-accent)_10%,transparent)]' : 'border-[var(--lms-line)] bg-[var(--lms-bg-2)]/70'
    }`}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-black/5 text-xs font-black dark:bg-white/10">
        {row.rank <= 3 ? <Medal size={15} style={{ color: MEDAL_COLORS[row.rank - 1] }} /> : row.rank}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="truncate text-sm font-extrabold">{row.name}{row.isYou ? ' (You)' : ''}</p>
          {row.streakDays > 0 ? <LmsPill tone="warn"><Flame size={10} /> {row.streakDays}d</LmsPill> : null}
        </div>
        <p className="mt-0.5 text-[10px] text-[var(--lms-muted)]">
          {row.completedCards}/{row.totalCards} cards · quiz {row.quizAccuracy}% · {row.weeklyCompleted} this week
        </p>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
          <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-700" style={{ width: `${row.percent}%` }} />
        </div>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-lg font-black tabular-nums">{row.percent}%</p>
        <p className="text-[9px] font-bold uppercase tracking-wide text-[var(--lms-muted)]">complete</p>
      </div>
    </div>
  );
}

export default function LmsLeaderboardTab() {
  const [sectionId, setSectionId] = useState('');
  const query = useLmsLeaderboard(sectionId);
  const data = query.data ?? null;

  if (query.loading && !data) return <div className="lms-surface rounded-3xl p-5"><LmsSkeleton lines={6} /></div>;
  if (!data?.version || !data.rows.length) {
    return <LmsEmpty title="Leaderboard is warming up" body={!data?.version ? 'Publish an LMS curriculum to start tracking learning progress.' : 'No eligible learners yet. The leaderboard appears as soon as Sales users are active.'} />;
  }

  const top = data.rows.slice(0, 3);
  const rest = data.rows.slice(3);
  const podiumOrder = [top[1], top[0], top[2]].filter(Boolean) as LmsLeaderboardRow[];

  return (
    <div className="space-y-4">
      <div className="lms-surface flex flex-wrap items-center justify-between gap-3 rounded-3xl p-4">
        <div>
          <p className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-[.15em] text-amber-500"><Sparkles size={13} /> Learning leaderboard</p>
          <h3 className="mt-1 text-lg font-black tracking-tight">Where everyone stands</h3>
          <p className="text-[11px] text-[var(--lms-muted)]">Ranked by completion %, then completed cards, quiz score and weekly activity.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => setSectionId('')}
            className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition-colors ${!sectionId ? 'bg-[var(--lms-ink)] text-[var(--lms-bg-2)]' : 'bg-black/5 text-[var(--lms-muted)] hover:text-[var(--lms-ink)] dark:bg-white/10'}`}>
            Overall
          </button>
          {data.sections.map((s) => (
            <button key={s.id} type="button" onClick={() => setSectionId(s.id)}
              className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition-colors ${sectionId === s.id ? 'bg-[var(--lms-ink)] text-[var(--lms-bg-2)]' : 'bg-black/5 text-[var(--lms-muted)] hover:text-[var(--lms-ink)] dark:bg-white/10'}`}>
              {s.title}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-3 items-end gap-2 sm:gap-3">
        {podiumOrder.map((row, i) => {
          const visualRank = row.rank;
          const height = visualRank === 1 ? 'min-h-[170px]' : visualRank === 2 ? 'min-h-[145px]' : 'min-h-[125px]';
          const color = MEDAL_COLORS[visualRank - 1];
          return (
            <div key={row.userId} className={`lms-podium lms-surface flex ${height} flex-col items-center justify-end rounded-t-3xl border-b-0 px-2 pb-3 pt-4 text-center`}
              style={{ '--lms-i': i, borderTop: `3px solid ${color}` } as React.CSSProperties}>
              {visualRank === 1 ? <Crown size={18} style={{ color }} className="mb-1" /> : <Medal size={16} style={{ color }} className="mb-1" />}
              <LmsProgressRing value={row.percent} size={50} stroke={5} accent={visualRank === 1 ? 'amber' : visualRank === 2 ? 'sky' : 'rose'} />
              <p className="mt-2 w-full truncate text-xs font-black">{row.name}</p>
              <p className="text-[10px] text-[var(--lms-muted)]">#{visualRank} · {row.completedCards}/{row.totalCards} cards</p>
            </div>
          );
        })}
      </div>

      <div className="space-y-2">
        {rest.map((row) => <RankRow key={row.userId} row={row} />)}
      </div>

      {data.you && data.you.rank <= 3 ? (
        <div className="sticky bottom-2 z-10">
          <div className="rounded-2xl bg-[var(--lms-bg-2)]/95 p-1 shadow-xl backdrop-blur">
            <RankRow row={data.you} />
          </div>
        </div>
      ) : null}
      {data.you && data.you.rank > 3 ? (
        <div className="sticky bottom-2 z-10 rounded-2xl bg-[var(--lms-bg-2)]/95 p-1 shadow-xl backdrop-blur">
          <RankRow row={data.you} />
        </div>
      ) : null}
      {!data.you ? <p className="text-center text-[11px] text-[var(--lms-muted)]">You are viewing this leaderboard outside the ranked Sales learner list.</p> : null}
    </div>
  );
}
