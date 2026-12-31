"use client";

// ProviderDrawer.tsx — one provider: its accounts (each a named integration with
// its OWN inbound endpoint), the setup sheet for the selected one, and recent
// activity. Creating/editing an account replaces the body instead of stacking a
// second drawer.

import React, { useState } from "react";
import {
  Activity, AlertCircle, ArrowUpRight, Check, CirclePause, CirclePlay, Inbox,
  Link2, Pencil, Plus, Settings2, Trash2, XCircle,
} from "lucide-react";
import { Badge, Button, Drawer, TabBar } from "@/components/ui";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { relAgo } from "@/lib/format";
import { removeInstance, saveInstance, testInstance } from "@/integrations/gateway-api";
import { copyText } from "@/integrations/gateway-copy";
import { categoryLabel, sourceFor, sourcesForProvider } from "@/integrations/gateway-pure";
import type { InstanceView, ProviderManifest, SourceStat } from "@/integrations/gateway-types";
import { AccountForm } from "./AccountForm";
import { ProviderActivity } from "./ProviderActivity";
import { ProviderSetup } from "./ProviderSetup";
import { ApflowSetup, OutboundActivity } from './ApflowSetup';
import { CategoryBadge, DeliveryBadge, DirectionBadge, EmptyState, ProviderMark } from "./gateway-ui";

type DrawerTab = "accounts" | "setup" | "activity";

function EnabledSwitch({ on, busy, onToggle, label }: { on: boolean; busy: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={`${on ? "Disable" : "Enable"} ${label}`}
      disabled={busy} onClick={onToggle}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${on ? "bg-[var(--color-brand-indigo)]" : "bg-[var(--border-card)]"}`}>
      <span className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${on ? "translate-x-[18px]" : "translate-x-0.5"}`} />
    </button>
  );
}

function AccountCard({
  row, selected, busy, onEdit, onTest, onToggle, onDelete, onSetup,
}: {
  row: InstanceView;
  selected: boolean;
  busy: boolean;
  onEdit: () => void;
  onTest: () => void;
  onToggle: () => void;
  onDelete: () => void;
  onSetup: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const managed = row.provider === 'ap_flow' && !!row.config.subscriptionId;
  const copy = async () => {
    if (!row.webhookUrl) return;
    if (await copyText(row.webhookUrl)) { setCopied(true); setTimeout(() => setCopied(false), 1500); }
  };
  return (
    <div className={`rounded-xl border bg-[var(--bg-card)] p-3.5 transition ${selected ? "border-[var(--color-brand-indigo)]/45 shadow-[var(--shadow-soft)]" : "border-[var(--border-card)]"}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="truncate text-xs font-extrabold text-[var(--text-primary)]">{row.label}</p>
            <Badge tone={row.enabled ? "success" : "warning"} dot>{row.enabled ? "enabled" : "paused"}</Badge>
          </div>
          <p className="mt-0.5 font-mono text-[10px] text-[var(--text-tertiary)]">{sourceFor(row.provider, row.instanceKey)} · updated {relAgo(row.updatedAt)}</p>
        </div>
        {managed ? <Badge tone="neutral">Managed webhook</Badge> : <EnabledSwitch on={row.enabled} busy={busy} onToggle={onToggle} label={row.label} />}
      </div>

      <div className="mt-2.5 rounded-lg bg-[var(--bg-input)] px-2.5 py-2">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]"><Link2 size={10} /> Inbound endpoint</span>
          {row.webhookUrl ? (
            <button type="button" onClick={() => void copy()} className="inline-flex items-center gap-1 text-[10px] font-bold text-[var(--color-brand-indigo)] transition hover:underline">
              {copied ? <Check size={11} /> : <ArrowUpRight size={11} />}{copied ? "Copied" : "Copy"}
            </button>
          ) : null}
        </div>
        <code className="mt-1 block break-all font-mono text-[10px] text-[var(--text-primary)]">{row.webhookUrl || "Outbound only — this integration never receives pushes"}</code>
      </div>

      <div className="mt-2 grid gap-x-3 gap-y-1 text-[10px] sm:grid-cols-2">
        <div className="min-w-0"><span className="text-[var(--text-tertiary)]">Base URL </span><span className="truncate font-mono text-[var(--text-primary)]">{row.baseUrl || "—"}</span></div>
        <div className="flex items-center gap-1.5"><span className="text-[var(--text-tertiary)]">Delivery</span><DeliveryBadge mode={row.deliveryMode} /></div>
        <div className="sm:col-span-2"><span className="text-[var(--text-tertiary)]">Credentials </span><span className="text-[var(--text-primary)]">{row.secretKeys.length ? row.secretKeys.join(", ") : "none stored"}</span></div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-1">
        <Button size="sm" variant="secondary" icon={<Activity size={12} />} onClick={onTest} disabled={busy}>Test</Button>
        <Button size="sm" variant="ghost" icon={<Pencil size={12} />} onClick={onEdit} disabled={busy}>Edit</Button>
        <Button size="sm" variant="ghost" icon={<Settings2 size={12} />} onClick={onSetup}>Setup</Button>
        {!managed && <><Button size="sm" variant="ghost" icon={row.enabled ? <CirclePause size={12} /> : <CirclePlay size={12} />} onClick={onToggle} disabled={busy}>{row.enabled ? "Pause" : "Enable"}</Button>
        <Button size="sm" variant="ghost" icon={<Trash2 size={12} />} onClick={onDelete} disabled={busy} className="ml-auto text-[var(--color-danger)]">Delete</Button></>}
      </div>
    </div>
  );
}

export function ProviderDrawer({
  manifest, instances, categories, stats, onClose, onChanged, onViewActivity, onOpenAi,
}: {
  manifest: ProviderManifest;
  instances: InstanceView[];
  categories: Record<string, string>;
  stats: SourceStat[];
  onClose: () => void;
  onChanged: () => void;
  onViewActivity: (provider: string) => void;
  onOpenAi: () => void;
}) {
  const [tab, setTab] = useState<DrawerTab>("accounts");
  const [mode, setMode] = useState<"list" | "form">("list");
  const [editing, setEditing] = useState<InstanceView | null>(null);
  const [selectedId, setSelectedId] = useState(instances[0]?.id || "");
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [deleteRow, setDeleteRow] = useState<InstanceView | null>(null);
  const [deleting, setDeleting] = useState(false);
  const selected = instances.find((row) => row.id === selectedId) || instances[0] || null;

  const run = async (id: string, action: () => Promise<string>) => {
    setBusyId(id); setNotice(""); setActionError("");
    try {
      setNotice(await action());
      onChanged();
    } catch (error: any) {
      setActionError(String(error?.message || "Action failed"));
    } finally {
      setBusyId("");
    }
  };

  const test = (row: InstanceView) => run(row.id, async () => {
    const result = await testInstance(row.id);
    if (!result.ok) throw new Error(result.detail || "Connection test failed.");
    return `Connection test passed for ${row.label}.` + (row.provider === 'ap_flow' ? ` ${result.detail}` : '');
  });

  const toggle = (row: InstanceView) => run(row.id, async () => {
    await saveInstance({ enabled: !row.enabled }, row.id);
    return row.enabled ? `${row.label} paused.` : `${row.label} enabled.`;
  });

  const confirmDelete = async () => {
    if (!deleteRow) return;
    setDeleting(true); setActionError("");
    try {
      await removeInstance(deleteRow.id);
      setDeleteRow(null); setNotice(`${deleteRow.label} deleted. Its ingest log is preserved.`);
      onChanged();
    } catch (error: any) { setActionError(String(error?.message || "Could not delete this integration")); }
    finally { setDeleting(false); }
  };

  const tabs = [
    { key: "accounts" as const, label: "Integrations", count: instances.length },
    { key: "setup" as const, label: "Setup" },
    { key: "activity" as const, label: "Activity" },
  ];
  const providerSources = sourcesForProvider(stats, manifest.provider);
  const webhookCount = instances.filter((row) => !!row.webhookUrl).length;

  return (
    <>
      <Drawer
        width="max-w-3xl"
        title={mode === "form" ? (editing ? `Edit ${editing.label}` : `New ${manifest.label} integration`) : manifest.label}
        subtitle={mode === "form"
          ? `${manifest.label} · each integration keeps its own endpoint`
          : `${categoryLabel(categories, manifest.category)} · ${instances.length} integration${instances.length === 1 ? "" : "s"} · ${webhookCount} endpoint${webhookCount === 1 ? "" : "s"}`}
        onClose={onClose}
        headerRight={mode === "list" && manifest.instanceRequired ? (
          <Button size="sm" variant="primary" icon={<Plus size={13} />} onClick={() => { setEditing(null); setMode("form"); }}>New integration</Button>
        ) : null}
      >
        {mode === "form" ? (
          <AccountForm key={editing?.id || "new"} manifest={manifest} instance={editing}
            onCancel={() => { setMode("list"); setEditing(null); }}
            onSaved={(message) => { setMode("list"); setEditing(null); setNotice(message); setActionError(""); onChanged(); }} />
        ) : (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4">
              <ProviderMark provider={manifest.provider} size={44} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5"><CategoryBadge category={manifest.category} label={categoryLabel(categories, manifest.category)} /><DirectionBadge direction={manifest.direction} /></div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">{manifest.description}</p>
              </div>
            </div>

            <TabBar items={tabs} active={tab} onChange={setTab} variant="segmented" size="sm" ariaLabel="Provider sections" />

            {tab === "accounts" && (
              <div className="space-y-3">
                {notice && <p className="flex items-start gap-1.5 rounded-lg bg-[var(--color-success)]/10 px-3 py-2 text-[11px] font-semibold text-[var(--color-success)]"><Check size={12} className="mt-0.5" /> {notice}</p>}
                {actionError && <p className="flex items-start gap-1.5 rounded-lg bg-[var(--color-danger)]/10 px-3 py-2 text-[11px] font-semibold text-[var(--color-danger)]"><AlertCircle size={12} className="mt-0.5" /> {actionError}</p>}
                {!manifest.instanceRequired ? (
                  <EmptyState icon={<XCircle size={18} />} title="Managed in the AI tab"
                    body="OpenAI-compatible providers run on the shared AI pool: keys, strategy, health and live tests live in the AI tab, not on this page."
                    action={<Button size="sm" variant="primary" onClick={onOpenAi}>Open AI providers</Button>} />
                ) : !instances.length ? (
                  <EmptyState icon={<Inbox size={18} />} title="No integration yet" body={`Create the first ${manifest.label} integration. It gets its own endpoint, so adding a second one never touches the first.`}
                    action={<Button size="sm" variant="primary" icon={<Plus size={13} />} onClick={() => { setEditing(null); setMode("form"); }}>Create integration</Button>} />
                ) : (
                  instances.map((row) => (
                    <AccountCard key={row.id} row={row} selected={selected?.id === row.id} busy={busyId === row.id}
                      onEdit={() => { setEditing(row); setMode("form"); }}
                      onTest={() => void test(row)}
                      onToggle={() => void toggle(row)}
                      onDelete={() => setDeleteRow(row)}
                      onSetup={() => { setSelectedId(row.id); setTab("setup"); }} />
                  ))
                )}
                {!!instances.length && (
                  <p className="text-[10px] text-[var(--text-tertiary)]">Pausing keeps already-staged events; new outbound calls skip paused integrations. Deleting one never deletes the ingest log.</p>
                )}
              </div>
            )}

            {tab === "setup" && (
              <>
                {notice && <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--color-success)]"><Check size={12} /> {notice}</p>}
                {manifest.provider === 'ap_flow' ? <ApflowSetup key={selected?.id} accounts={instances} selected={selected} onSelect={setSelectedId} onChanged={onChanged} /> :
                  <ProviderSetup manifest={manifest} instances={instances} selectedId={selected?.id || ""} onSelect={setSelectedId} />}
              </>
            )}

            {tab === "activity" && (
              <>
                {manifest.provider === 'ap_flow' && instances.map(row => <OutboundActivity key={row.id} account={row} />)}
                <ProviderActivity provider={manifest.provider} onViewActivity={() => onViewActivity(manifest.provider)} />
              </>
            )}

            {!instances.length && manifest.instanceRequired && providerSources.length > 0 && (
              <p className="text-[10px] text-[var(--text-tertiary)]">{providerSources.reduce((sum, row) => sum + row.n, 0)} existing events were recorded before this integration was removed; they remain replayable in Activity.</p>
            )}
          </div>
        )}
      </Drawer>
      <ConfirmDialog
        open={!!deleteRow}
        title="Delete this integration?"
        message={<>{deleteRow?.label ? <b>{deleteRow.label}</b> : "This integration"} will be removed, and its endpoint stops accepting deliveries. Staged events and the ingest log are kept and can still be replayed.</>}
        confirmLabel="Delete integration"
        busy={deleting}
        onCancel={() => setDeleteRow(null)}
        onConfirm={() => void confirmDelete()}
      />
    </>
  );
}
