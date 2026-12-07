"use client";

// LiveCallAccount — while an agent's paired phone dials a customer, that
// customer's account opens in the agent's Founder OS by itself: the same
// Customer Master drawer (record, contacts, addresses, call-log thread) they
// would get by clicking the row in Customer Master. A new dial opens the new
// account; closing it keeps it closed for that call (the pill re-opens it).
// Agents without Customer Master access get the same record read-only.
// Mounted once in the app shell (every page); non-agents fetch once and never subscribe.
import { useEffect, useId, useRef, useState } from "react";
import { PhoneCall } from "lucide-react";
import { useLiveQuery, type LiveQueryResult } from "@/hooks/useLiveData";
import CustomerDrawer from "@/components/master-data/CustomerDrawer";
import Sections from "@/components/master-data/customer-drawer/Sections";
import BusinessOutstanding from "@/components/master-data/BusinessOutstanding";
import RecordHero, { type CopyState } from "@/components/master-data/customer-drawer/RecordHero";
import { Drawer } from "@/components/master-data/ui";
import { DIALER_EVENTS, LIVE_STATE_LABEL, dialerApi, type MyLiveCall } from "@/telecalling/dialer";

function ReadOnlyAccount({ data, onClose }: { data: MyLiveCall; onClose: () => void }) {
  const c = data.customer;
  const titleId = useId();
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const copyTimer = useRef<number | null>(null);
  useEffect(() => () => {
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
  }, []);
  if (!c) return null;

  const copyPhone = async (phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopyState("idle"), 1800);
  };

  return (
    <Drawer
      open
      onClose={onClose}
      labelledBy={titleId}
      headerClassName="border-b border-indigo-100/80 bg-gradient-to-br from-indigo-50/90 via-white to-white px-4 py-4 dark:border-indigo-950/40 dark:from-indigo-950/25 dark:via-zinc-950 dark:to-zinc-950 sm:px-6 sm:py-5"
      footer={<p className="text-[11px] text-zinc-500 dark:text-zinc-400">Live call record · Read-only</p>}
      title={
        <RecordHero shown={c} titleId={titleId} copyState={copyState} onCopyPhone={(phone) => void copyPhone(phone)} />
      }
    >
      <span className="sr-only" role="status" aria-live="polite">
        {copyState === "copied" ? "Phone number copied." : copyState === "error" ? "Could not copy the phone number." : ""}
      </span>
      <Sections shown={c} detail={c} draft={null} editing={false} set={() => undefined}
        typeBases={[]} canManage={false} extraSections={[]} typeError={null} />
      {/* The live agent may set the situation on the account they are calling. */}
      <BusinessOutstanding customerId={c.id} allowSituation />
    </Drawer>
  );
}

function AgentLive({ q }: { q: LiveQueryResult<MyLiveCall> }) {
  const [closedKey, setClosedKey] = useState<string | null>(null);
  const live = q.data?.live ?? null;
  if (!live) return null;
  const open = closedKey !== live.callKey && !!live.customerId;
  const close = () => setClosedKey(live.callKey);

  return (
    <>
      <button type="button" onClick={() => setClosedKey(null)} disabled={!live.customerId}
        className="fixed bottom-4 left-1/2 z-[95] flex -translate-x-1/2 items-center gap-2 rounded-full bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-lg disabled:cursor-default">
        <PhoneCall className="h-3.5 w-3.5 animate-pulse" />
        {LIVE_STATE_LABEL[live.state] ?? live.state}: {live.name || live.mobile}
        {live.mobile && live.name ? <span className="font-normal opacity-80">{live.mobile}</span> : null}
        {!live.customerId && <span className="font-normal opacity-80">· not in Customer Master</span>}
        {live.customerId && !open && <span className="underline">Open account</span>}
      </button>
      {open && q.data?.canOpenMaster && (
        <CustomerDrawer key={live.callKey} customerId={live.customerId} seed={null} canEdit={q.data.canEditMaster}
          canManage={false} canDelete={false} onClose={close} onSaved={() => undefined} />
      )}
      {open && q.data && !q.data.canOpenMaster && <ReadOnlyAccount data={q.data} onClose={close} />}
    </>
  );
}

/**
 * ONE query for everybody. An agent listens to `device-calls` (every phone
 * sync emits it) with a 20 s poll for a dropped socket; a non-agent listens to
 * nothing (it used to refetch on EVERY live event in the app) and only retries
 * while the first answer failed — a failed probe used to leave an agent
 * without the auto-open until a full page reload.
 */
export default function LiveCallAccount() {
  const [agent, setAgent] = useState(false);
  const q = useLiveQuery(dialerApi.myLive, {
    events: agent ? DIALER_EVENTS : [],
    pollMs: agent ? 20_000 : undefined,
  });
  const isAgent = !!q.data?.agent;
  useEffect(() => setAgent(isAgent), [isAgent]);
  const failed = !q.data && !!q.error;
  useEffect(() => {
    if (!failed) return;
    const id = setTimeout(q.refresh, 30_000);
    return () => clearTimeout(id);
  }, [failed, q.refresh]);
  return q.data?.agent ? <AgentLive q={q} /> : null;
}