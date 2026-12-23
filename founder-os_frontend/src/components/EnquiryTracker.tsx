"use client";

import React, { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { queryStatusByEnquiry } from "@/enquiry-threads/query-status";
import { useEnquiryData } from "@/hooks/useEnquiryData";
import { useLiveEvent } from "@/hooks/useLiveData";
import { useAuth } from "@/auth/AuthContext";
import { Button, Skeleton, SkeletonCard } from "@/components/ui";
import { useDeskInbox } from "@/enquiry-threads/useThreads";
import { useQueriedEnquiries } from "@/enquiry-threads/useQueriedEnquiries";
import EnquiryList from "@/components/EnquiryList";
import EnquiryDetail from "@/components/EnquiryDetail";
import EnquiryModal from "@/components/EnquiryModal";
import Lightbox from "@/components/Lightbox";
import LiveToast from "@/components/enquiry-tracker/LiveToast";
import type { LiveToastData, LiveToastKind } from "@/components/enquiry-tracker/LiveToast";
import type { Enquiry, Comment, EnquiryItem } from "@/types";
import { enquiryLabel } from "@/types";
import { isOpenSpecFlag } from "@/enquiry/queue";

// Sales Enquiries dashboard (mounted as the `enquiry-tracker` automation).
// Sales-only: the full daily pipeline with PII + lead attribution.
// Procurement and Management have their own pending-only dashboards
// (`enquiry-procurement`, `enquiry-management`) — no tabs here.
export default function EnquiryTracker({ createTrigger = null, externalOpenId = null, onExternalOpened = undefined }: {
  /** Quick Capture "Create enquiry": opens the modal prefilled for this lead. */
  createTrigger?: { prefill: import("@/components/enquiry-modal/lead-prefill").LeadPrefill; nonce: number } | null;
  /** Quick Capture "Open enquiry": jumps the tracker to this row. */
  externalOpenId?: string | null;
  onExternalOpened?: () => void;
} = {}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingEnquiry, setEditingEnquiry] = useState<Enquiry | null>(null);
  // Quick Capture "Create enquiry": a lead row hands a prefill; the modal
  // opens in create mode with the lead attached.
  const [leadPrefill, setLeadPrefill] = useState<import("@/components/enquiry-modal/lead-prefill").LeadPrefill | null>(null);
  useEffect(() => {
    if (!createTrigger) return;
    setEditingEnquiry(null);
    setLeadPrefill(createTrigger.prefill);
    setIsAddModalOpen(true);
  }, [createTrigger]);
  // Quick Capture "Open enquiry": jump to the row, then release the trigger.
  useEffect(() => {
    if (!externalOpenId) return;
    setSelectedId(externalOpenId);
    onExternalOpened?.();
  }, [externalOpenId, onExternalOpened]);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ images: string[]; index: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Live intimations: toast when an enquiry transitions to finalized
  // (rates ready) or gains a spec flag (needs correction) while open.
  const [rateToast, setRateToast] = useState<LiveToastData | null>(null);
  const rateStatusRef = useRef<Record<string, string>>({});
  const flagCountRef = useRef<Record<string, number>>({});
  const specDiffCountRef = useRef<Record<string, number>>({});
  const loopCountRef = useRef<Record<string, number>>({});
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flashToast = useCallback((id: string, label: string, title: string, kind: LiveToastKind) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setRateToast({ id, label, title, kind });
    toastTimer.current = setTimeout(() => setRateToast(null), 10000);
  }, []);

  const flashRateToast = useCallback((id: string, label: string, title: string) => {
    flashToast(id, label, title, "rates");
  }, [flashToast]);

  // Access is governed ONLY by the admin-panel grant (enquiry-tracker scope):
  // whoever can open this dashboard sees the full sales pipeline — no
  // in-view department gates here.
  const { me } = useAuth();
  const isAdmin = !!me?.isAdmin || (me?.scopes ?? []).includes("admin");
  const {
    enquiries, comments, agents, currentAgent, loaded,
    addEnquiry, updateEnquiry, deleteEnquiry,
    addComment, updateItems, classifyItem, addRequirement, makeActivity, clients,
    saveError: itemsSaveError, dismissSaveError: dismissItemsSaveError,
    mergeSingle,
  } = useEnquiryData("sales", { salesQueue: true });
  // Fallback telecaller roster for root: /api/enquiries/agents is filtered for restricted viewers; Telecaller table is the source of truth for UN fallback
  const [telecallers, setTelecallers] = useState<any[]>([]);
  useEffect(() => {
    if (!isAdmin) return;
    fetch("/api/telecallers", { cache: "no-store" })
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        const list = Array.isArray(d?.telecallers) ? d.telecallers : Array.isArray(d) ? d : [];
        if (list.length) setTelecallers(list.map((t: any, i: number) => { const name = t.displayName || t.name; return { id: String(t.id), name, initials: (name||"").split(" ").map((w:string)=>w[0]).join("").slice(0,2).toUpperCase()||"UN", color: ['#6366f1','#10b981','#f59e0b','#f43f5e','#06b6d4','#8b5cf6','#ec4899','#84cc16'][i%8], status:'active' as const }; }));
      })
      .catch(()=>{});
  }, [isAdmin]);

  const selectedEnquiry = enquiries.find((e) => e.id === selectedId) || null;
  const inbox = useDeskInbox("sales");
  // Compact rows show each enquiry's open queries: asked (waiting on
  // management) vs answered (Sales' turn to read and resolve).
  const queryStatus = useMemo(() => queryStatusByEnquiry(inbox.open, "sales"), [inbox.open]);
  // Queries lens must also see sent/quoted enquiries that carry an open query
  // but are not in the queue payload (same fix as Management Review).
  const threadEnquiryIds = useMemo(
    () => [...new Set(inbox.open.map((t) => String(t.enquiryId ?? "")).filter(Boolean))],
    [inbox.open],
  );
  const knownIds = useMemo(() => new Set(enquiries.map((e) => e.id)), [enquiries]);
  const threadRev = useMemo(() => inbox.open.map((t) => `${t.id}:${t.updatedAt}`).join("|"), [inbox.open]);
  const queriedRows = useQueriedEnquiries(threadEnquiryIds, knownIds, threadRev);
  // Customer Master is its own tab in the Sales bar (same masterCapabilities
  // gate in sales/tabs.ts) — no second in-board toggle here.

  // List rows arrive WITHOUT item media bytes (payload size) — backfill the
  // full row (photos, loops) the moment it is opened, same pattern as the
  // procurement/management dashboards. Saves from slim rows are safe: the
  // backend preserves stored media on empty incoming.
  useEffect(() => {
    if (selectedId) void mergeSingle(selectedId);
  }, [selectedId, mergeSingle]);

  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  // Seed known statuses from the initial fetch (fills gaps only — live events
  // own the refs after that), so the first transition after opening still fires.
  useEffect(() => {
    if (!loaded) return;
    for (const e of enquiries) {
      if (rateStatusRef.current[e.id] === undefined) rateStatusRef.current[e.id] = e.rateStatus ?? "";
      if (flagCountRef.current[e.id] === undefined) {
        flagCountRef.current[e.id] = (e.items ?? []).filter((it) => isOpenSpecFlag(it)).length;
      }
      if (specDiffCountRef.current[e.id] === undefined) {
        specDiffCountRef.current[e.id] = (e.items ?? []).reduce((n, it) => n + (it.rates ?? []).filter((r) => r.specSame === false).length, 0);
      }
      if (loopCountRef.current[e.id] === undefined) {
        loopCountRef.current[e.id] = (e.items ?? []).reduce((n, it) => n + (Array.isArray((it as any)?.loops) ? (it as any).loops.length : 0), 0);
      }
    }
  }, [loaded, enquiries]);

  useLiveEvent((e: any) => {
    // Scope-safe: live events carry summaries only (this is toast-only — the
    // full payload refetches in useEnquiryData).
    if (!e || e.type !== "enquiries") return;
    const s = e.summary ?? e.enquiry;
    if (!s) return;
    const id = String(s.id ?? e.id ?? e.enquiryId ?? "");
    if (!id) return;
    const raw = e.enquiry ?? {};
    const label = enquiryLabel({ dailyNo: s.dailyNo ?? null, createdAt: s.createdAt ?? "", source: s.source ?? "TL" });
    const title = String(s.title || "Untitled enquiry");
    const next = String(s.rateStatus ?? raw.rateStatus ?? "");
    const prev = rateStatusRef.current[id];
    rateStatusRef.current[id] = next;
    if (next === "finalized" && prev !== undefined && prev !== "finalized") {
      flashRateToast(id, label, title);
    }
    // Late-quote reopen: a finalized row dropped back to rates_received means
    // a new vendor quote (or management alternate) cleared the decision —
    // sales can revise the quoted price from here once re-decided.
    if (prev === "finalized" && next === "rates_received") {
      flashToast(id, label, title, "reopened");
    }
    const flagged = typeof s.flaggedCount === "number"
      ? s.flaggedCount
      : ((raw.items ?? []) as any[]).filter((it) => (Array.isArray((it as any)?.loops) ? (it as any).loops : []).some((l: any) => l?.kind === 'spec' && l?.status === 'open')).length;
    const prevFlagged = flagCountRef.current[id];
    flagCountRef.current[id] = flagged;
    if (prevFlagged !== undefined && flagged > prevFlagged) {
      flashToast(id, label, title, "spec");
    }
    const diffs = typeof s.specDiffCount === "number"
      ? s.specDiffCount
      : ((raw.items ?? []) as any[]).reduce((n, it) => n + ((it?.rates ?? []).filter((r: any) => r?.specSame === false).length), 0);
    const prevDiffs = specDiffCountRef.current[id];
    specDiffCountRef.current[id] = diffs;
    if (prevDiffs !== undefined && diffs > prevDiffs) {
      flashToast(id, label, title, "specdiff");
    }
    const loopCount = typeof s.loopCount === "number"
      ? s.loopCount
      : ((raw.items ?? []) as any[]).reduce((n, it) => n + (Array.isArray((it as any)?.loops) ? (it as any).loops.length : 0), 0);
    const prevLoops = loopCountRef.current[id];
    loopCountRef.current[id] = loopCount;
    if (prevLoops !== undefined && loopCount > prevLoops) {
      const isPrivilegedToast = !!(me as any)?.isRoot || !!me?.isAdmin || (me?.scopes ?? []).includes("admin");
      if (!isPrivilegedToast) flashToast(id, label, title, "loop");
    }
  });

  const handleSaveEnquiry = useCallback(async (data: any) => {
    setIsSaving(true);
    setSaveError(null);
    let newId: string | null = null;
    try {
      const additionalRequirements = Array.isArray(data.additionalRequirements) ? data.additionalRequirements.filter((r: string) => r.trim()) : [];

      if (editingEnquiry) {
        const original = editingEnquiry;
        const changes: string[] = [];
        if (original.status !== data.status) changes.push(`Status updated from ${original.status.toUpperCase()} to ${data.status.toUpperCase()}`);
        if (original.priority !== data.priority) changes.push(`Priority changed from ${original.priority.toUpperCase()} to ${data.priority.toUpperCase()}`);
        if (original.assignedAgentId !== data.assignedAgentId) changes.push(`Lead changed to ${agents.find((a) => a.id === data.assignedAgentId)?.name || ""}`);
        const activities = [...(original.activities || [])];
        changes.forEach((text) => activities.push(makeActivity("status_change", text, original.assignedAgentId)));
        const edited: Partial<Enquiry> = {
          source: data.source,
          clientCompany: data.clientCompany, contactName: data.contactName, contactEmail: data.contactEmail,
          contactPhone: data.contactPhone, description: data.description,
          priority: data.priority, status: data.status, assignedAgentId: data.assignedAgentId,
          fieldStaffId: data.fieldStaffId || "",
          additionalRequirements, activities, items: data.items || [],
          organizationId: data.organizationId || "",
        };
        // Send only what this form changed: the rest may have moved since.
        const same = (k: string) => JSON.stringify((original as any)[k] ?? "") === JSON.stringify((edited as any)[k] ?? "");
        for (const k of Object.keys(edited)) if (same(k)) delete (edited as any)[k];
        if (Object.keys(edited).length > 0) {
          await updateEnquiry(original.id, edited, edited.items ? original.items : undefined);
        }
      } else {
        const saved = await addEnquiry({
          source: data.source || "TL", clientCompany: data.clientCompany, contactName: data.contactName,
          contactEmail: data.contactEmail, contactPhone: data.contactPhone, title: "",
          description: data.description, priority: data.priority, status: data.status,
          assignedAgentId: data.assignedAgentId || "", fieldStaffId: data.fieldStaffId || "", imageUrls: data.imageUrls || [],
          activities: data.activities || [], additionalRequirements, items: data.items || [],
          organizationId: data.organizationId || "",
          clientLink: data.clientLink,
          captureLeadId: data.captureLeadId || "",
          id: "", createdAt: "", updatedAt: "",
        } as any);
        newId = saved?.id || null;
      }
      // No polling: the save is applied optimistically above, and the
      // backend's AI extraction broadcasts a live `enquiries/updated` event
      // (handled in useEnquiryData) that merges the structured fields into
      // the visible row within seconds.
      setIsAddModalOpen(false);
      setEditingEnquiry(null);
      if (newId) setSelectedId(newId);
    } catch (e: any) {
      console.error("save failed", e);
      setSaveError(e?.message || "Failed to save enquiry");
    } finally {
      setIsSaving(false);
    }
  }, [agents, editingEnquiry, updateEnquiry, addEnquiry, makeActivity]);

  const handleOpenLightbox = useCallback((url: string, list?: string[], idx?: number) => {
    const images = Array.isArray(list) && list.length > 0 ? list.filter(Boolean) : [url].filter(Boolean);
    if (images.length === 0) return;
    const index = typeof idx === "number" && images[idx] ? idx : Math.max(0, images.indexOf(url));
    setLightbox({ images, index });
  }, []);

  const handleDeleteEnquiry = useCallback(async (id: string, remark: string) => {
    await deleteEnquiry(id, remark);
    if (selectedId === id) setSelectedId(null);
  }, [selectedId, deleteEnquiry]);

  const handleUpdateStatus = useCallback(async (id: string, newStatus: Enquiry["status"]) => {
    await updateEnquiry(id, { status: newStatus });
  }, [updateEnquiry]);

  const handleUpdateAgent = useCallback(async (id: string, newAgentId: string) => {
    await updateEnquiry(id, { assignedAgentId: newAgentId });
  }, [updateEnquiry]);

  const handleAddComment = useCallback(async (newComment: Comment) => {
    await addComment(newComment);
  }, [addComment]);

  const handleUpdateItems = useCallback(async (id: string, itemsOrFn: EnquiryItem[] | ((items: EnquiryItem[]) => EnquiryItem[])) => {
    return updateItems(id, itemsOrFn, "sales");
  }, [updateItems]);

  // "Add via AI" — server-side append to FRESH stored items (never a
  // full-array echo of possibly-stale client state, which once wiped an
  // enquiry's AI-split lines — Enquiry No 3 - 30 SEP TL, 2026-09-30).
  const handleAddRequirement = useCallback(async (id: string, text: string, imageUrls?: string[]) => {
    return addRequirement(id, text, undefined, imageUrls);
  }, [addRequirement]);

  const handleMarkSent = useCallback(async (id: string) => {
    await updateEnquiry(id, { rateStatus: 'sent' });
  }, [updateEnquiry]);

  // Conclude revision: an under-revision row goes back out as Sent once every
  // line the revision added is decided — the server re-checks that scope and
  // refuses with the count while a new line is still unquoted.
  const handleConcludeRevision = useCallback(async (id: string) => {
    await updateEnquiry(id, { concludeRevision: true } as Partial<Enquiry>);
  }, [updateEnquiry]);

  // Price-memory accept: item already has a known rate — skip the loop.
  // Updater form: reads latest items at execution time, so a concurrent
  // in-flight save can't be wiped by this one-click accept.
  // AI inferred product pick: null = keep the item unclassified.
  const handleClassifyItem = useCallback(async (id: string, itemIndex: number, productId: string | null) => {
    await classifyItem(id, itemIndex, productId === null ? { action: "unclassified" } : { productId });
  }, [classifyItem]);

  const handleAcceptSuggestion = useCallback(async (id: string, itemIndex: number) => {
    await updateItems(id, (items) => (items ?? []).map((it, i) => (i === itemIndex ? { ...it, rateAvailable: true } : it)), "sales");
  }, [updateItems]);

  const handleExportCSV = useCallback(() => {
    const rows = [["EST No.", "Company", "Contact", "Title", "Status", "Priority"]];
    for (const e of enquiries) {
      rows.push([e.estNumber, e.clientCompany, e.contactName, e.title, e.status, e.priority]);
    }
    const csv = rows.map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "enquiries.csv"; a.click();
    URL.revokeObjectURL(url);
  }, [enquiries]);

  if (!loaded) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading enquiries">
        <Skeleton className="h-16 w-full" />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {selectedEnquiry ? (
        <EnquiryDetail selectedEnquiry={selectedEnquiry} agents={agents} currentAgent={currentAgent} comments={comments}
          ratesMode="none"
          onUpdateStatus={(id, s) => void handleUpdateStatus(id, s)}
          onUpdateAgent={(id, a) => void handleUpdateAgent(id, a)}
          onAddComment={(c) => void handleAddComment(c)}
          onUpdateItems={handleUpdateItems}
          onAddRequirement={(id, text, imageUrls) => void handleAddRequirement(id, text, imageUrls)}
          saveError={itemsSaveError}
          onDismissSaveError={dismissItemsSaveError}
          onAcceptSuggestion={(id, idx) => handleAcceptSuggestion(id, idx)}
          onClassifyItem={(id, idx, productId) => handleClassifyItem(id, idx, productId)}
          onMarkSent={(id) => handleMarkSent(id)}
          onConcludeRevision={(id) => handleConcludeRevision(id)}
          onDeleteEnquiry={handleDeleteEnquiry}
          onOpenEdit={(e) => { setEditingEnquiry(e); setIsAddModalOpen(true); }}
          onBack={() => setSelectedId(null)}
          onOpenLightbox={handleOpenLightbox}
        />
      ) : (
        <EnquiryList enquiries={enquiries} agents={agents.length ? agents : telecallers} currentAgentId={currentAgent?.id ?? null} isAdmin={isAdmin}
          queryStatus={queryStatus}
          extraRows={queriedRows}
          onViewDetail={(id) => { setSelectedId(id); }}
          onOpenCreate={() => { setEditingEnquiry(null); setIsAddModalOpen(true); }}
          onExportCSV={handleExportCSV}
          onImportCSV={() => {}}
          fileInputRef={fileInputRef}
          triggerCSVInput={() => fileInputRef.current?.click()}
        />
      )}

      {isAddModalOpen && (
        <EnquiryModal key={(editingEnquiry?.id || "new-enquiry") + (leadPrefill?.captureLeadId ?? "")}
          isOpen={isAddModalOpen} onClose={() => { if (!isSaving) { setIsAddModalOpen(false); setEditingEnquiry(null); setLeadPrefill(null); } }}
          editingEnquiry={editingEnquiry} prefill={leadPrefill} agents={agents} currentAgent={currentAgent}
          clients={clients}
          onSave={(d) => void handleSaveEnquiry(d)}
          isSaving={isSaving} saveError={saveError}
        />
      )}

      {rateToast && (
        <LiveToast
          toast={rateToast}
          onOpen={() => { setSelectedId(rateToast.id); setRateToast(null); }}
          onDismiss={() => setRateToast(null)}
        />
      )}

      {lightbox && (
        <Lightbox
          images={lightbox.images}
          initialIndex={lightbox.index}
          image={null}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}