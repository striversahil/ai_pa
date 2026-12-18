'use client';

// RehomeEstimateSection — Controller: sales-head/root can move ANY estimate to
// any region by linking it to an ACTIVE Customer Master client (region derives
// from the client's district) and set its consumer/reseller type beside it.
// Region-only picks are gone: to change a client's region edit its district /
// location in Customer Master (existing district sequence propagation).
import { useCallback, useState } from 'react';
import { Search, MoveRight } from 'lucide-react';
import type { ClientSearchHit } from '@/client-link/api';
import { clientHitFromCustomer } from '@/client-link/customer-hit';
import { useClientTypes } from '@/client-link/hooks';
import type { MasterCustomerDetail } from '@/master-data/types';
import { segPill, type SegmentKind } from '@/telecalling/segment-pill';
import CreateCustomerModal from '../master-data/CreateCustomerModal';
import ClientSearchPicker from '../sales-controller-panel/ClientSearchPicker';

interface EstimateHit {
  estimateId: string;
  estimateNumber?: string;
  customerName?: string;
  total?: number;
  status?: string;
  region?: string;
  customerId?: string;
  linkedCustomerName?: string;
  date?: string;
  segment?: SegmentKind;
  segmentSource?: string;
}

const SEGMENT_OPTIONS = [
  { value: '', label: 'Follow client' },
  { value: 'consumer', label: 'End consumer' },
  { value: 'reseller', label: 'Reseller' },
] as const;

interface Props {
  busy: boolean;
  setBusy: (b: boolean) => void;
  setError: (e: string | null) => void;
  refreshAll: () => void;
}

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'sent', label: 'Sent' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'declined', label: 'Declined' },
] as const;

function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(n);
}

export default function RehomeEstimateSection({ busy, setBusy, setError, refreshAll }: Props) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<string>('all');
  const [hits, setHits] = useState<EstimateHit[]>([]);
  const [searched, setSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [targetClient, setTargetClient] = useState<Record<string, ClientSearchHit | null>>({});
  const [targetSeg, setTargetSeg] = useState<Record<string, SegmentKind>>({});
  const [creatingFor, setCreatingFor] = useState<string | null>(null);
  const types = useClientTypes();

  const search = useCallback(async () => {
    const query = q.trim();
    if (!query) {
      setHits([]);
      setSearched(false);
      return;
    }
    setSearching(true);
    setError(null);
    try {
      const params = new URLSearchParams({ q: query, status, limit: '20' });
      const res = await fetch(`/api/telecalling/estimates?${params.toString()}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || `Search failed (${res.status})`);
      setHits(((body?.items ?? []) as EstimateHit[]).slice(0, 20));
      setSearched(true);
    } catch (e: any) {
      setError(e?.message ?? 'Search failed');
    } finally {
      setSearching(false);
    }
  }, [q, status, setError]);

  const move = useCallback(async (hit: EstimateHit) => {
    const estimateId = hit.estimateId;
    const picked = targetClient[estimateId];
    const segment = targetSeg[estimateId];
    const needsClient = Boolean(picked?.id && picked.region)
      && (picked?.id !== (hit.customerId ?? '') || picked?.region !== (hit.region ?? ''));
    if (!needsClient && segment === undefined) return;
    setBusy(true);
    setError(null);
    try {
      if (needsClient && picked) {
        const res = await fetch(`/api/estimates/${encodeURIComponent(estimateId)}/region`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ customerId: picked.id }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body?.error || `Client mapping failed (${res.status})`);
      }
      if (segment !== undefined && segment !== (hit.segment ?? '')) {
        const res = await fetch('/api/telecalling/estimate-segments', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ estimateId, segment }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body?.error || `Segment save failed (${res.status})`);
      }
      setTargetClient((prev) => { const { [estimateId]: _omit, ...rest } = prev; return rest; });
      setTargetSeg((prev) => { const { [estimateId]: _omit, ...rest } = prev; return rest; });
      setHits((prev) => prev.map((h) => (h.estimateId === estimateId
        ? {
            ...h,
            region: needsClient && picked ? picked.region : h.region,
            customerId: needsClient && picked ? picked.id : h.customerId,
            linkedCustomerName: needsClient && picked ? picked.name : h.linkedCustomerName,
            segment: segment ?? h.segment,
          }
        : h)));
      refreshAll();
    } catch (e: any) {
      setError(e?.message ?? 'Move failed');
    } finally {
      setBusy(false);
    }
  }, [targetClient, targetSeg, setBusy, setError, refreshAll]);

  const onCreated = (customer: MasterCustomerDetail) => {
    const hit = clientHitFromCustomer(customer);
    if (creatingFor) setTargetClient((prev) => ({ ...prev, [creatingFor]: hit }));
    setCreatingFor(null);
    refreshAll();
  };

  const segOf = (h: EstimateHit): SegmentKind => targetSeg[h.estimateId] ?? (h.segment ?? '');
  const dirty = (h: EstimateHit): boolean => {
    const picked = targetClient[h.estimateId];
    return Boolean(picked?.id && picked.region)
      && (picked?.id !== (h.customerId ?? '') || picked?.region !== (h.region ?? ''));
  };

  return (
    <section className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50 p-5 dark:border-zinc-800 dark:bg-zinc-900">
      <div>
        <h3 className="flex items-center gap-2 text-lg font-bold">
          <MoveRight className="h-4 w-4 text-indigo-500" />
          Re-home estimates
        </h3>
        <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
          Move any estimate to another region by linking it to an active Customer Master client — the
          region follows the client&apos;s district. To change a linked client&apos;s location, edit its
          district in Customer Master / the Sales region district sequence. The type (end consumer /
          reseller) can be set in the same step; every change is audited on the client trail.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">Estimate no. or customer</span>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void search(); }}
            placeholder="EST-023673 or customer name"
            className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-800 dark:bg-zinc-950"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">Status</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-800 dark:bg-zinc-950"
          >
            {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <button
          type="button"
          onClick={() => void search()}
          disabled={searching || !q.trim()}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          <Search className="h-3.5 w-3.5" />
          {searching ? 'Searching…' : 'Search'}
        </button>
      </div>

      {searched && hits.length === 0 && <p className="text-xs text-zinc-500">No estimates match that search.</p>}

      {hits.length > 0 && (
        <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
          {hits.map((h) => (
            <div key={h.estimateId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-zinc-900 dark:text-white">
                  {h.customerName ?? '—'}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span>{h.estimateNumber ?? h.estimateId} · ₹{fmtNum(Number(h.total ?? 0))} · {h.status ?? '—'}</span>
                  <span className={`rounded-full border px-1.5 py-px font-sans text-[9px] font-bold ${segPill(segOf(h))}`}>
                    {(h.segment || 'unclassified')}{h.segmentSource === 'manual' ? ' · pinned' : ''}
                  </span>
                  <span>in <b>{h.region || 'unmapped'}</b></span>
                </div>
                <div className="mt-0.5 truncate text-[10px] text-zinc-500 dark:text-zinc-400">
                  Client: <b>{h.linkedCustomerName || 'not linked'}</b>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <select
                  value={targetSeg[h.estimateId] ?? (h.segment ?? '')}
                  onChange={(e) => setTargetSeg((prev) => ({ ...prev, [h.estimateId]: e.target.value as SegmentKind }))}
                  title="Type for this estimate only — Follow client hands it back"
                  className="rounded-lg border border-zinc-300 bg-zinc-100 px-2 py-1.5 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                >
                  {SEGMENT_OPTIONS.map((o) => <option key={o.value || 'client'} value={o.value}>{o.label}</option>)}
                </select>
                <ClientSearchPicker
                  value={targetClient[h.estimateId] ?? null}
                  onChange={(hit) => setTargetClient((prev) => ({ ...prev, [h.estimateId]: hit }))}
                  onCreate={() => setCreatingFor(h.estimateId)}
                  disabled={busy}
                  placeholder="Pick new active client…"
                />
                <button
                  onClick={() => void move(h)}
                  disabled={busy || (!dirty(h) && (targetSeg[h.estimateId] ?? (h.segment ?? '')) === (h.segment ?? ''))}
                  title={dirty(h) ? 'Map estimate to this client (region follows district)' : targetSeg[h.estimateId] ? 'Set the type' : 'Pick a client or change type'}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {dirty(h) ? 'Map' : 'Apply'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <CreateCustomerModal
        open={!!creatingFor}
        onClose={() => setCreatingFor(null)}
        onCreated={onCreated}
        typeOptions={types}
      />
    </section>
  );
}
