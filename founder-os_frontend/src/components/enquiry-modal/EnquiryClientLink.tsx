// enquiry-modal/EnquiryClientLink.tsx — the Customer Master account of an
// EXISTING enquiry (edit form): shows the link or the pending request, and lets
// an unlinked enquiry be mapped now (saved on its own, not with the form).
import React, { useState } from "react";
import { useEnquiryLink } from "@/client-link/hooks";
import { clientLinkError, saveEnquiryLink, type ClientLinkInput } from "@/client-link/api";
import ClientAccountPicker from "./ClientAccountPicker";

export default function EnquiryClientLink({ enquiryId }: { enquiryId: string }) {
  const { state, reload } = useEnquiryLink(enquiryId);
  const [value, setValue] = useState<ClientLinkInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!state) return null;
  const { link, request } = state;

  if (link) {
    return (
      <p className="text-[11px] text-[var(--text-tertiary)]">
        Client account: <span className="font-semibold text-emerald-600">{link.customerName || link.customerId}</span>
        {link.unitName ? <span className="text-[var(--text-tertiary)]"> · {link.unitName}</span> : null}
      </p>
    );
  }
  if (request?.status === "pending") {
    return (
      <p className="text-[11px] font-semibold text-amber-600">
        New account “{request.name}” is waiting for a team lead / the sales head to approve it.
      </p>
    );
  }
  const save = async () => {
    const msg = clientLinkError(value);
    if (msg) { setErr(msg); return; }
    setBusy(true);
    setErr(null);
    try { await saveEnquiryLink(enquiryId, value!); setValue(null); reload(); } catch (e: any) { setErr(e?.message || "Could not save the account"); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 rounded-xl border border-dashed border-[var(--border-card)] p-3">
      {request?.status === "rejected" && (
        <p className="text-[11px] font-semibold text-rose-500">
          New account “{request.name}” was rejected by {request.decidedByName}: {request.decisionNote}
        </p>
      )}
      <ClientAccountPicker value={value} onChange={(v) => { setValue(v); setErr(null); }} error={err} />
      <button type="button" onClick={save} disabled={busy || !value}
        className="px-3 py-1.5 bg-brand-indigo text-white font-bold text-xs rounded-lg cursor-pointer disabled:opacity-50">
        {busy ? "Saving…" : "Save client account"}
      </button>
    </div>
  );
}
