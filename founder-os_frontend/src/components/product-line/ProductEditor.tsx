"use client";

// ProductEditor.tsx — one product, fully editable: label, category (with a
// rename-everywhere action), aliases (chips), active toggle and its spec ask.
// Everything here feeds the KYP JSON download; nothing is hand-typed elsewhere.
import React, { useMemo, useState } from "react";
import { Lock, Plus, Save, Tag, Trash2, Unlock, X } from "lucide-react";
import { ConfirmDialog, Drawer } from "@/components/ui";
import { dangerBtn, field, ghostBtn, label, primaryBtn } from "../product-line-dashboard/helpers";
import type { ProductMutations } from "@/product-line/hooks";
import type { GuideRow, KypProduct } from "@/product-line/types";
import { ProductAttachments } from "./ProductAttachments";
import { SpecsEditor } from "./SpecsEditor";

const errMsg = (e: unknown) => String((e as any)?.message ?? "save failed");

interface Props {
  product: KypProduct;
  guide: GuideRow[];
  categories: string[];
  canEdit: boolean;
  /** Catalogue writers may manage attachments even when the definition is frozen. */
  canEditAttachments?: boolean;
  mut: ProductMutations;
  onClose: () => void;
  onChanged: () => void;
  onDelete: () => void;
  /** Management (full) may conclude/reopen; procurement sees the lock + a
   *  request button instead. */
  isFull?: boolean;
  onConclude?: (concluded: boolean) => void;
  /** Procurement: raise a change request for a concluded product. */
  onRequest?: () => void;
}

export function ProductEditor({ product, guide, categories, canEdit, canEditAttachments = canEdit, mut, onClose, onChanged, onDelete, isFull = false, onConclude, onRequest }: Props) {
  const [name, setName] = useState(product.label);
  const [category, setCategory] = useState(product.category);
  const [aliases, setAliases] = useState<string[]>(product.aliases);
  const [aliasDraft, setAliasDraft] = useState("");
  const [orderSheet, setOrderSheet] = useState(!!product.orderSheetEnabled);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameTo, setRenameTo] = useState(product.category);

  const dirty = name !== product.label || category !== product.category ||
    aliases.join("|") !== product.aliases.join("|") || orderSheet !== !!product.orderSheetEnabled;

  const catOptions = useMemo(
    () => [...new Set([...categories, product.category])].sort(),
    [categories, product.category],
  );

  const addAlias = () => {
    const v = aliasDraft.trim();
    if (!v) return;
    if (!aliases.includes(v)) setAliases([...aliases, v]);
    setAliasDraft("");
  };

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await mut.saveProduct(product.id, { name: name.trim(), category, aliases, orderSheetEnabled: orderSheet });
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const renameCategory = async () => {
    const to = renameTo.trim();
    if (!to || to === category) { setRenaming(false); return; }
    setBusy(true);
    setErr(null);
    try {
      const out: any = await mut.renameCategory(category, to);
      setCategory(to);
      setRenaming(false);
      onChanged();
      setErr(`Renamed in ${out?.updated ?? 0} product${out?.updated === 1 ? "" : "s"}.`);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      title={product.label}
      subtitle={<>key <span className="font-mono">{product.key}</span> · {guide.length} specs · {product.required.length} required</>}
      onClose={onClose}
      width="max-w-2xl"
    >
      <div className="space-y-4">
          {err ? (
            <div className="text-xs font-semibold text-[var(--color-danger)] bg-[var(--bg-input)] rounded-xl px-3 py-2">{err}</div>
          ) : null}

          {product.concluded ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              <Lock size={13} />
              <span className="min-w-0 flex-1">
                Concluded by management{product.concludedBy ? ` (${product.concludedBy})` : ""} — the product definition is frozen.
              </span>
              {isFull && onConclude ? (
                <button type="button" className={ghostBtn} onClick={() => onConclude(false)}><Unlock size={12} /> Reopen</button>
              ) : onRequest ? (
                <button type="button" className={ghostBtn} onClick={onRequest}>Request change</button>
              ) : null}
            </div>
          ) : isFull && onConclude ? (
            <button type="button" className={ghostBtn} onClick={() => onConclude(true)}>
              <Lock size={12} /> Conclude product
            </button>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <span className={label}>Product name</span>
              <input className={field} value={name} onChange={(e) => setName(e.target.value)} disabled={!canEdit} />
            </div>
            <div>
              <span className={label}>Category</span>
              <div className="flex items-center gap-1.5">
                <select className={field} value={category} onChange={(e) => setCategory(e.target.value)} disabled={!canEdit}>
                  {catOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <button type="button" className={ghostBtn} title="Rename this category on every product" disabled={!isFull}
                  onClick={() => { setRenaming((v) => !v); setRenameTo(category); }}>
                  <Tag size={13} />
                </button>
              </div>
            </div>
          </div>

          {renaming && isFull ? (
            <div className="flex flex-col gap-2 rounded-xl border border-dashed border-[var(--border-card)] p-2.5 sm:flex-row sm:items-end">
              <div className="flex-1">
                <span className={label}>Rename “{category}” to</span>
                <input className={field} value={renameTo} onChange={(e) => setRenameTo(e.target.value)} autoFocus />
              </div>
              <button type="button" className={`${primaryBtn} w-full sm:w-auto`} disabled={busy || !renameTo.trim()} onClick={() => void renameCategory()}>
                Rename everywhere
              </button>
            </div>
          ) : null}

          <div>
            <span className={label}>Aliases — Indian mandi / OEM names used for matching ({aliases.length})</span>
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {aliases.map((a) => (
                <span key={a} className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-lg bg-[var(--bg-input)] text-[11px] font-semibold text-[var(--text-secondary)]">
                  {a}
                  {canEdit ? (
                    <button type="button" className="opacity-60 hover:opacity-100" aria-label={`Remove ${a}`}
                      onClick={() => setAliases(aliases.filter((x) => x !== a))}>
                      <X size={11} />
                    </button>
                  ) : null}
                </span>
              ))}
              {!aliases.length ? <span className="text-[11px] text-[var(--text-tertiary)]">none yet</span> : null}
            </div>
            {canEdit ? (
              <div className="mt-2 flex flex-col gap-1.5 sm:flex-row sm:items-center">
                <input
                  className={field}
                  placeholder="add an alias, e.g. Resham ki jali"
                  value={aliasDraft}
                  onChange={(e) => setAliasDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addAlias(); } }}
                />
                <button type="button" className={`${ghostBtn} w-full sm:w-auto`} onClick={addAlias}><Plus size={13} /> Add</button>
              </div>
            ) : null}
          </div>

          <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-t border-[var(--border-card)] bg-[var(--bg-card)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:static md:mx-0 md:bg-transparent md:p-0 md:pt-3">
            <button type="button" className={`${primaryBtn} flex-1 sm:flex-none`} disabled={!canEdit || busy || !dirty} onClick={() => void save()}>
              <Save size={13} /> Save product
            </button>
            <button type="button" className={`${ghostBtn} flex-1 sm:flex-none`} disabled={!dirty} onClick={() => {
              setName(product.label); setCategory(product.category); setAliases(product.aliases); setOrderSheet(!!product.orderSheetEnabled); setErr(null);
            }}>
              Reset
            </button>
            <button type="button" className={`${dangerBtn} w-full sm:ml-auto sm:w-auto`} disabled={!isFull} title={isFull ? undefined : "Only management can delete a product"} onClick={() => setConfirmDelete(true)}>
              <Trash2 size={13} /> Delete product
            </button>
          </div>

          <div className="border-t border-[var(--border-card)] pt-3">
            {product.concluded && !isFull ? (
              <div className="space-y-2">
                <span className={label}>Specs ({guide.length}) — frozen while concluded</span>
                <ul className="space-y-1">
                  {[...guide].sort((a, b) => a.sortOrder - b.sortOrder).map((g) => (
                    <li key={g.id} className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--text-primary)]">{g.question}</span>
                      <span className="font-mono text-[var(--text-tertiary)]">{g.attrKey}</span>
                      {g.isRequired ? <span className="text-[var(--color-danger)]">required</span> : null}
                    </li>
                  ))}
                  {!guide.length ? <li className="text-[11px] text-[var(--text-tertiary)]">No specs yet.</li> : null}
                </ul>
              </div>
            ) : (
              <SpecsEditor
                product={{ ...product, label: name, category, aliases }}
                guide={guide}
                mut={mut}
                onChanged={onChanged}
                onError={setErr}
              />
            )}
          </div>

          <div className="border-t border-[var(--border-card)] pt-3">
            <label className="flex cursor-pointer items-start gap-2">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[var(--color-brand-indigo)]"
                checked={orderSheet}
                onChange={(e) => setOrderSheet(e.target.checked)}
                disabled={!canEdit}
              />
              <span>
                <span className="block text-xs font-bold text-[var(--text-primary)]">Order sheet</span>
                <span className="block text-[10px] text-[var(--text-tertiary)]">
                  Print this product as a Product Order Sheet (HTML form preview + PDF) in Product Line → Order sheets and Sales → Products.
                </span>
              </span>
            </label>
          </div>

          <ProductAttachments
            product={{ ...product, label: name, category, aliases }}
            guide={guide}
            canEdit={canEditAttachments}
            canEditDefinition={canEdit}
            mut={mut}
            onChanged={onChanged}
          />

          {product.ask?.length ? (
            <div className="border-t border-[var(--border-card)] pt-3">
              <span className={label}>Ask prompt (from the schema, read-only in the UI)</span>
              <ul className="mt-1 space-y-1 text-[11px] text-[var(--text-secondary)] list-disc pl-4">
                {product.ask.map((a) => <li key={a}>{a}</li>)}
              </ul>
            </div>
          ) : null}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this product?"
        message={
          <>
            <b>{product.label}</b> and its {guide.length} spec question{guide.length === 1 ? "" : "s"} are removed from the
            catalogue. Products that still have vendor quotes are refused — delete those rates first. The KYP export stops
            listing this product immediately.
          </>
        }
        confirmLabel="Delete product"
        onConfirm={() => { setConfirmDelete(false); onDelete(); }}
        onCancel={() => setConfirmDelete(false)}
      />
    </Drawer>
  );
}
