"use client";

import React, { useEffect, useRef, useState } from "react";
import ConfirmDialog from "../ui/ConfirmDialog";
import Markdown from "../Markdown";
import {
  HIRING_DOC_LABEL,
  type HiringDocKind,
  type HrHiringDoc,
  type HrHiringPosition,
} from "@/hr/types";
import { markdownFor } from "@/hr/hiring-positions";
import { saveHiringDoc } from "@/hr/api";

const field = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950";

function starterTemplate(kind: HiringDocKind, positionName: string): string {
  if (kind === "jd") {
    return `# ${positionName} — Job Description\n\n## About the role\n\n## Responsibilities\n- \n\n## Requirements\n- \n\n## Compensation & growth\n`;
  }
  if (kind === "sop") {
    return `# ${positionName} — SOP\n\n## Purpose\n\n## Daily routine\n1. \n\n## Do / don't\n- \n`;
  }
  return `# ${positionName} — Screening Questionnaire\n\n## Must-ask\n1. \n\n## Good-to-have\n1. \n\n## Red flags\n- \n`;
}

function toolbar(action: string, value: string, selStart: number, selEnd: number): { text: string; start: number; end: number } {
  const before = value.slice(0, selStart);
  const sel = value.slice(selStart, selEnd);
  const after = value.slice(selEnd);
  if (action === "h") {
    const insert = `## ${sel || "Heading"}`;
    return { text: before + insert + after, start: before.length, end: before.length + insert.length };
  }
  if (action === "b") {
    const insert = `**${sel || "bold"}**`;
    return { text: before + insert + after, start: before.length + 2, end: before.length + insert.length - 2 };
  }
  if (action === "i") {
    const insert = `*${sel || "italic"}*`;
    return { text: before + insert + after, start: before.length + 1, end: before.length + insert.length - 1 };
  }
  if (action === "list") {
    const insert = sel || "- ";
    const text = before.endsWith("\n") || before === "" ? before + insert + after : before + "\n" + insert + after;
    const at = text.indexOf(insert) + insert.length;
    return { text, start: at, end: at };
  }
  const insert = `[${sel || "link"}](https://)`;
  return { text: before + insert + after, start: before.length + insert.length - 10, end: before.length + insert.length - 1 };
}

/**
 * One editable markdown document (JD / SOP / questionnaire) for a position.
 * View mode renders markdown; Edit swaps to textarea + live preview side by
 * side (stacked on mobile); explicit Save/Cancel, Cmd/Ctrl+S to save.
 */
export default function PositionDocEditor({
  position,
  kind,
  canManage,
  onChanged,
}: {
  position: HrHiringPosition;
  kind: HiringDocKind;
  canManage: boolean;
  onChanged: () => void;
}) {
  const doc: HrHiringDoc | null = markdownFor(position, kind);
  const label = HIRING_DOC_LABEL[kind];
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement | null>(null);

  const dirty = editing && draft !== (doc?.content ?? "");

  const startEdit = () => {
    setDraft(doc?.content ?? starterTemplate(kind, position.name));
    setError(null);
    setEditing(true);
  };

  const cancel = () => {
    if (dirty) { setConfirmDiscard(true); return; }
    setEditing(false);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await saveHiringDoc(position.id, kind, draft);
      setEditing(false);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed — please retry.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, draft]);

  const applyTool = (action: string) => {
    const el = areaRef.current;
    if (!el) return;
    const next = toolbar(action, draft, el.selectionStart ?? draft.length, el.selectionEnd ?? draft.length);
    setDraft(next.text);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.start, next.end);
    });
  };

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500">{label}</span>
        {canManage && !editing && (
          <button
            type="button"
            onClick={startEdit}
            className="rounded-lg px-2.5 py-1 text-[11px] font-bold text-indigo-600 hover:bg-indigo-500/10 dark:text-indigo-400"
          >
            {doc ? "Edit" : "Write"}
          </button>
        )}
      </div>

      {!editing ? (
        doc ? (
          <div className="max-h-64 overflow-y-auto">
            <Markdown text={doc.content} className="md-text text-[13px]" />
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-zinc-300 px-3 py-4 text-center text-[11px] text-zinc-500 dark:border-zinc-700">
            {canManage ? `No ${label.toLowerCase()} yet — write it as markdown.` : "Not written yet."}
          </div>
        )
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1">
            {[
              { key: "h", label: "H", title: "Heading" },
              { key: "b", label: "B", title: "Bold" },
              { key: "i", label: "I", title: "Italic" },
              { key: "list", label: "• List", title: "Bullet list" },
              { key: "link", label: "🔗", title: "Link" },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => applyTool(t.key)}
                title={t.title}
                className="rounded-lg border border-zinc-200 px-2 py-1 text-[11px] font-bold text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                {t.label}
              </button>
            ))}
            <span className="ml-auto hidden text-[10px] text-zinc-400 sm:inline">Ctrl/⌘+S to save · Esc cancels</span>
          </div>
          <div className="grid gap-2 lg:grid-cols-2">
            <textarea
              ref={areaRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") cancel(); }}
              rows={14}
              spellCheck={false}
              placeholder="Write markdown…"
              className={`${field} font-mono text-[13px] leading-relaxed`}
            />
            <div className="max-h-[380px] overflow-y-auto rounded-lg border border-zinc-200 bg-zinc-50/50 p-3 dark:border-zinc-800 dark:bg-zinc-900/40">
              {draft.trim() ? (
                <Markdown text={draft} className="md-text text-[13px]" />
              ) : (
                <p className="text-[11px] text-zinc-400">Live preview appears here.</p>
              )}
            </div>
          </div>
          {error && <p className="text-[11px] font-bold text-rose-500">{error}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={cancel}
              disabled={busy}
              className="rounded-lg bg-zinc-100 px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-200 disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={save}
              disabled={busy}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmDiscard}
        title="Discard changes?"
        message={<>You have unsaved edits to this {label.toLowerCase()}. Discard them?</>}
        confirmLabel="Discard"
        onConfirm={() => { setConfirmDiscard(false); setEditing(false); }}
        onCancel={() => setConfirmDiscard(false)}
      />
    </div>
  );
}
