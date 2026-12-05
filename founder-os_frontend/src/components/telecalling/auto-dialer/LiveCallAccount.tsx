"use client";

// LiveCallAccount — while an agent's paired phone dials a customer, that
// customer's account opens in the agent's Founder OS by itself: the same
// Customer Master drawer (record, contacts, addresses, call-log thread) they
// would get by clicking the row in Customer Master. A new dial opens the new
// account; closing it keeps it closed for that call (the pill re-opens it).
// Agents without Customer Master access get the same record read-only.
// Mounted once in the app shell; non-agents fetch once and never subscribe.
import { useState } from "react";
import { PhoneCall } from "lucide-react";
import { useLiveQuery } from "@/hooks/useLiveData";
import CustomerDrawer from "@/components/master-data/CustomerDrawer";
import Sections from "@/components/master-data/customer-drawer/Sections";
import { Drawer } from "@/components/master-data/ui";
import { DIALER_EVENTS, LIVE_STATE_LABEL, dialerApi, type MyLiveCall } from "@/telecalling/dialer";

function ReadOnlyAccount({ data, onClose }: { data: MyLiveCall; onClose: () => void }) {
  const c = data.customer;
  if (!c) return null;
  return (
    <Drawer open onClose={onClose} title={<h3 className="truncate text-base font-semibold">{c.company || c.name}</h3>}
      subtitle={<p className="text-xs text-zinc-500">{[c.city, c.state, c.zone].filter(Boolean).join(" · ")}</p>}>
      <Sections shown={c} detail={c} draft={null} editing={false} set={() => undefined}
        typeBases={[]} canManage={false} extraSections={[]} typeError={null} />
    </Drawer>
  );
}

function AgentLive() {
  // Every phone sync emits `device-calls`; the poll covers a dropped socket.
  const q = useLiveQuery(dialerApi.myLive, { events: DIALER_EVENTS, pollMs: 20_000 });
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

export default function LiveCallAccount() {
  const probe = useLiveQuery(dialerApi.myLive, {});
  return probe.data?.agent ? <AgentLive /> : null;
}
