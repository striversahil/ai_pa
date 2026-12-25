import React, { useEffect, useMemo, useRef, useState } from "react";
import { useUnsavedWork } from "@/hooks/useUnsavedWork";
import { Agent, Enquiry, EnquiryItem } from "../types";
import { useLiveQuery } from "@/hooks/useLiveData";
import { useSharedLiveQuery } from "@/hooks/useSharedLiveQuery";
import { defaultOrganizationCode, fetchOrganizations, ORG_EVENTS } from "@/sales/organizations";
import ItemBoxList from "./ItemBoxList";
import SourcePicker, { isMarketingChannel } from "./enquiry-modal/source-picker";
import { enquirySourceForCapture } from "@/digital-marketing/sources";
import ClientAccountPicker from "./enquiry-modal/ClientAccountPicker";
import EnquiryClientLink from "./enquiry-modal/EnquiryClientLink";
import { clientLinkError, type ClientLinkInput } from "@/client-link/api";
import { leadPrefillFor, withCaptureLeadId, type LeadPrefill } from "./enquiry-modal/lead-prefill";
import { OverlayPortal, OVERLAY_Z } from "@/components/ui/Overlay";

interface EnquiryModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingEnquiry: Enquiry | null;
  /** Quick Capture "Create enquiry": prefill a fresh form (create only). */
  prefill?: LeadPrefill | null;
  agents: Agent[];
  currentAgent: Agent;
  clients?: Array<{ name: string; openEstimates: number; enquiries: number }>;
  redacted?: boolean;
    onSave: (data: {
    source: string;
    /** Field-staff referral origin (required when source = "Field Staff"). */
    fieldStaffId: string;
    clientCompany: string;
    contactName: string;
    contactEmail: string;
    contactPhone: string;
    priority: "high" | "medium" | "low";
    status: Enquiry["status"];
    assignedAgentId: string;
    description: string;
    imageUrls: string[];
    items: EnquiryItem[];
    /** Create only: the Customer Master account (picked or requested). */
    clientLink?: ClientLinkInput;
    /** Create only: Quick Capture lead this enquiry comes from. */
    captureLeadId?: string;
    /** Business unit the enquiry is filed under ('' = unmapped). */
    organizationId: string;
  }) => void;
  isSaving?: boolean;
  saveError?: string | null;
}

export default function EnquiryModal({
  isOpen,
  onClose,
  editingEnquiry,
  prefill = null,
  agents,
  currentAgent,
  clients = [],
  redacted = false,
  onSave,
  isSaving = false,
  saveError = null
}: EnquiryModalProps) {
  const pre = leadPrefillFor(editingEnquiry, prefill);
  const [formCompany, setFormCompany] = useState(() => editingEnquiry?.clientCompany || pre?.clientCompany || "");
  const [formContactName, setFormContactName] = useState(() => editingEnquiry?.contactName || pre?.contactName || "");
  const [formContactEmail, setFormContactEmail] = useState(() => editingEnquiry?.contactEmail || pre?.contactEmail || "");
  const [formContactPhone, setFormContactPhone] = useState(() => editingEnquiry?.contactPhone || pre?.contactPhone || "");
  // Description has no input here (item-driven): edit keeps it, create sends it untouched.
  const [formDescription, setFormDescription] = useState(() => editingEnquiry?.description || pre?.description || "");
  // SourcePicker group: the saved source is always the channel
  // (`Enquiry No 3 - 19 NOV Meta`); legacy `AI` opens as TL.
  const preSource = !editingEnquiry ? enquirySourceForCapture(pre?.sourceName || "") : "";
  const [formSource, setFormSource] = useState<string>(() => {
    const s = editingEnquiry?.source || preSource || "TL";
    return s === "AI" ? "TL" : s;
  });
  const [formChannel, setFormChannel] = useState<string>(() => {
    const s = editingEnquiry?.source || preSource || "";
    return isMarketingChannel(s) ? String(s) : "";
  });
  const sourceGroup = isMarketingChannel(formSource) || formSource === "Marketing" ? "Marketing" : formSource;
  const [formFieldStaffId, setFormFieldStaffId] = useState<string>(() => editingEnquiry?.fieldStaffId || "");
  const [attribError, setAttribError] = useState<string | null>(null);
  const [clientLink, setClientLink] = useState<ClientLinkInput | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  // Active field staff from the sales roster (the agents list is already
  // filtered to not-deleted, not-absent staff by the backend).
  const fieldStaffOptions = agents.filter((a) => a.type === 'field_staff');
  const selectedFieldStaff = fieldStaffOptions.find((a) => a.id === formFieldStaffId) || null;
  const [formItems, setFormItems] = useState<EnquiryItem[]>(() => (editingEnquiry?.items || []).map((it) => ({ ...it, media: [...(it.media ?? [])] })));
  // Business unit (2026-12-16): the agent picks the organization. A new enquiry
  // defaults to the sales head's marked default, which arrives with the catalog
  // — a pick the agent has already made always wins.
  const orgList = useSharedLiveQuery("sales:organizations", fetchOrganizations, { events: ORG_EVENTS, pollMs: 300_000, staleMs: 300_000 });
  const organizations = orgList.data?.organizations ?? [];
  const [formOrg, setFormOrg] = useState(() => editingEnquiry?.organizationId || "");
  useEffect(() => {
    if (editingEnquiry || formOrg || !organizations.length) return;
    setFormOrg(defaultOrganizationCode(organizations));
  }, [editingEnquiry, formOrg, organizations]);

  const formSnapshot = useMemo(
    () => JSON.stringify({
      formCompany, formContactName, formContactEmail, formContactPhone, formDescription,
      formSource, formChannel, formFieldStaffId, formItems, formOrg, clientLink,
    }),
    [formCompany, formContactName, formContactEmail, formContactPhone, formDescription,
      formSource, formChannel, formFieldStaffId, formItems, formOrg, clientLink],
  );
  const baselineRef = useRef<string>("");
  const [formDirty, setFormDirty] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    baselineRef.current = formSnapshot;
    setFormDirty(false);
    // Re-baseline only when the modal opens for a different record.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editingEnquiry?.id]);
  useEffect(() => {
    if (!isOpen || !baselineRef.current) return;
    setFormDirty(formSnapshot !== baselineRef.current);
  }, [isOpen, formSnapshot]);
  useUnsavedWork(`enquiry-modal:${editingEnquiry?.id || pre?.captureLeadId || "new"}`, isOpen && formDirty && !isSaving);

  if (!isOpen) return null;

  const isCreate = !editingEnquiry;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // Marketing is a group — a channel is required, otherwise the backend
    // would silently normalize the `Marketing` marker to TL.
    if (sourceGroup === "Marketing" && !isMarketingChannel(formSource)) {
      setAttribError("Select Email / WhatsApp / Meta.");
      return;
    }
    // Field Staff referrals must name the staff member — the enquiry, its
    // region and the 20% generator credit belong to them.
    if (formSource === "Field Staff" && !formFieldStaffId) {
      setAttribError("Select the field staff this enquiry came from.");
      return;
    }
    setAttribError(null);
    const linkMsg = isCreate ? clientLinkError(clientLink) : null;
    setLinkError(linkMsg);
    if (linkMsg) return;

    // Unstructured intake: AI splits items + extracts lead fields afterwards.
    // Manual item boxes stay available on modify.
    const items = isCreate
      ? []
      : formItems.filter((it) => it.name.trim() || it.qty.trim() || it.spec.trim() || (it.media ?? []).length > 0);

    onSave(withCaptureLeadId(isCreate, pre, {
      source: formSource,
      fieldStaffId: formSource === "Field Staff" ? formFieldStaffId : "",
      clientCompany: formCompany,
      contactName: formContactName,
      contactEmail: formContactEmail,
      contactPhone: formContactPhone,
      priority: editingEnquiry?.priority || "medium",
      status: editingEnquiry?.status || "new",
      // Lead auto-detect: the creator's roster row owns the enquiry (resolved
      // server-side by login email); edits preserve the stored lead.
      assignedAgentId: editingEnquiry?.assignedAgentId || "",
      description: formDescription,
      // New logs are text-only (no enquiry-level photos — see the awareness
      // banner above); edits pass the stored imageUrls through untouched.
      imageUrls: isCreate ? [] : (editingEnquiry?.imageUrls || []),
      items,
      clientLink: isCreate && clientLink ? clientLink : undefined,
      organizationId: formOrg,
    }));
  };

  return (<OverlayPortal>
    <div className={`fixed inset-0 ${OVERLAY_Z} bg-black/60 backdrop-blur-xs flex items-center justify-center p-4`}>
      <div className="bg-[var(--bg-card)] border border-[var(--border-card)] rounded-2xl shadow-xl w-full max-w-[540px] max-h-[90vh] overflow-y-auto animate-fade-in flex flex-col">
        <div className="flex justify-between items-center px-5 py-4 border-b border-[var(--border-card)]">
          <h2 className="font-heading font-extrabold text-base md:text-lg">
            {editingEnquiry ? "Modify B2B Enquiry" : "Log New B2B Enquiry"}
          </h2>
          <button 
            onClick={onClose} 
            className="p-1 rounded-full hover:bg-[var(--bg-input)] transition-all cursor-pointer bg-transparent border-0"
            type="button"
          >
            <svg className="w-5 h-5 text-[var(--text-secondary)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
          <div className="p-5 space-y-4 overflow-y-auto flex-1">
            {isCreate ? (
            <>
            <div className="space-y-1">
              <label className="block text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">Enquiry — type or paste anything</label>
              <textarea
                placeholder={"e.g. Rajdhani Flour Mill, Haryana — 24GG Milling Fabric 136cm 50 mtr + conveyor belt fastener 1000 nos…\n\nWrite client + items in your own words; AI splits items, extracts details and checks past prices."}
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                rows={8}
                className="w-full px-3.5 py-2.5 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-xl outline-none focus:border-brand-indigo focus:bg-[var(--bg-card)] text-sm text-[var(--text-primary)] resize-y min-h-[160px]"
              />
            </div>
            <ClientAccountPicker value={clientLink} onChange={(v) => { setClientLink(v); setLinkError(null); }} error={linkError} />
            </>
            ) : !redacted && editingEnquiry ? <EnquiryClientLink enquiryId={editingEnquiry.id} /> : null}
            {(!isCreate && !redacted) && (
            <div className="space-y-1">
              <label className="block text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">Company Name</label>
              <input
                type="text"
                list="enquiry-client-list"
                placeholder="Select client or type a new one…"
                value={formCompany}
                onChange={(e) => setFormCompany(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-xl outline-none focus:border-brand-indigo focus:bg-[var(--bg-card)] text-sm text-[var(--text-primary)]"
              />
              <datalist id="enquiry-client-list">
                {clients.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.openEstimates > 0 ? `${c.openEstimates} open estimate${c.openEstimates === 1 ? "" : "s"}` : c.enquiries > 0 ? `${c.enquiries} enquir${c.enquiries === 1 ? "y" : "ies"}` : ""}
                  </option>
                ))}
              </datalist>
            </div>
            )}

            {!isCreate && !redacted && (
            <div className="space-y-1">
              <label className="block text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">Contact Person</label>
              <input type="text" placeholder="e.g. Sanjay Singhal" value={formContactName} onChange={(e) => setFormContactName(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-xl outline-none focus:border-brand-indigo focus:bg-[var(--bg-card)] text-sm text-[var(--text-primary)]" />
            </div>
            )}

            {!isCreate && !redacted && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="block text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">Contact Email</label>
                <input type="email" placeholder="e.g. sanjay.s@rajdhaniflour.in" value={formContactEmail} onChange={(e) => setFormContactEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-xl outline-none focus:border-brand-indigo focus:bg-[var(--bg-card)] text-sm text-[var(--text-primary)]" />
              </div>
              
              <div className="space-y-1">
                <label className="block text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">Contact Phone</label>
                <input type="text" placeholder="e.g. +91 98110 44521" value={formContactPhone} onChange={(e) => setFormContactPhone(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-xl outline-none focus:border-brand-indigo focus:bg-[var(--bg-card)] text-sm text-[var(--text-primary)]" />
              </div>
            </div>
            )}

            <div className="space-y-1">
              <label className="block text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">Business unit</label>
              <select
                value={formOrg}
                onChange={(e) => setFormOrg(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-xl outline-none focus:border-brand-indigo text-sm font-semibold cursor-pointer text-[var(--text-primary)]"
              >
                <option value="">No business unit</option>
                {organizations.filter((o) => o.active).map((o) => (
                  <option key={o.code} value={o.code}>{o.name || o.code}{o.isDefault ? " · default" : ""}</option>
                ))}
                {formOrg && !organizations.some((o) => o.code === formOrg) ? (
                  <option value={formOrg}>{formOrg} · not in the catalog</option>
                ) : null}
              </select>
              <p className="text-[11px] text-[var(--text-tertiary)]">
                The organization this enquiry is filed under. Its quotation prints this unit&apos;s own letterhead, and the Quotes board, the Analyzer and both dispatch views filter by it.
              </p>
            </div>

            <SourcePicker
              group={sourceGroup}
              channel={formChannel}
              error={sourceGroup === "Marketing" ? attribError : null}
              onGroup={(v) => {
                setAttribError(null);
                if (v === "Marketing") {
                  setFormSource(formChannel || "Marketing");
                } else {
                  setFormSource(v);
                }
                if (v !== "Field Staff") setFormFieldStaffId("");
              }}
              onChannel={(v) => { setFormChannel(v); setFormSource(v); setAttribError(null); }}
            />

            {formSource === "Field Staff" && (
              <div className="space-y-1">
                <label className="block text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">
                  Field staff <span className="text-rose-500">*</span>
                </label>
                <select
                  value={formFieldStaffId}
                  onChange={(e) => { setFormFieldStaffId(e.target.value); setAttribError(null); }}
                  className="w-full px-3.5 py-2.5 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-xl outline-none focus:border-brand-indigo text-sm font-semibold cursor-pointer text-[var(--text-primary)]"
                >
                  <option value="">Select the active field staff…</option>
                  {fieldStaffOptions.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}{a.region ? ` · ${a.region}` : " · no region"}
                    </option>
                  ))}
                </select>
                {fieldStaffOptions.length === 0 ? (
                  <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                    No active field staff in the Sales Roster — add one in the Controller tab first.
                  </p>
                ) : selectedFieldStaff && !selectedFieldStaff.region ? (
                  <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                    {selectedFieldStaff.name} has no region — this enquiry will land in Unmapped until root maps them.
                  </p>
                ) : (
                  <p className="text-[11px] text-[var(--text-tertiary)]">
                    The lead, its region and the 20% generator credit belong to this field staff. You are recorded as the logger.
                  </p>
                )}
                {attribError && <p className="text-[11px] font-semibold text-rose-500">{attribError}</p>}
              </div>
            )}

            {!isCreate && (
            <div className="space-y-2">
              <label className="block text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">Items ({formItems.length})</label>
              <ItemBoxList items={formItems} onChange={setFormItems} />
            </div>
            )}

            {!isCreate && formSource !== "B2B" && (
              <div className="space-y-2">
                <p className="text-[11px] text-[var(--text-tertiary)]">
                  Attach drawings / photos on each item below — there are no enquiry-level attachments.
                </p>
              </div>
            )}
          </div>

          <div className="px-5 py-4 border-t border-[var(--border-card)] flex justify-end gap-2 bg-[var(--bg-input)]/10">
            {saveError && <span className="text-xs text-red-500 font-semibold mr-auto">{saveError}</span>}
            <button 
              type="button" 
              onClick={onClose} 
              disabled={isSaving}
              className="inline-flex justify-center items-center px-4 py-2 border border-[var(--border-card)] hover:bg-[var(--bg-input)] font-bold text-xs rounded-lg cursor-pointer bg-transparent text-[var(--text-primary)] disabled:opacity-50"
            >
              Cancel
            </button>
            <button 
              type="submit" 
              disabled={isSaving}
              className="inline-flex justify-center items-center gap-2 px-4 py-2 bg-brand-indigo hover:opacity-90 text-white font-bold text-xs rounded-lg cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isSaving ? (
                <>
                  <span className="inline-block h-3 w-3 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  Processing with AI…
                </>
              ) : (editingEnquiry ? "Save Changes" : "Log Enquiry")}
            </button>
          </div>
        </form>
      </div>
    </div></OverlayPortal>
  );
}
