"use client";

import { useEffect, useState } from "react";
import { CalendarClock, Send, Sparkles, X } from "lucide-react";
import type { TemplateRecord } from "@/lib/types";
import { extractVariables, previewBody } from "@/lib/template-payload";
import { ScheduleDialog } from "../scheduler/schedule-dialog";

export function TemplatePicker({
  templates,
  phone,
  onClose,
  onSend,
  onScheduled,
  busy,
  error,
}: {
  templates: TemplateRecord[];
  phone: string;
  onClose: () => void;
  onSend: (templateId: string, params: Record<string, string>) => void;
  onScheduled?: (name: string) => void;
  busy: boolean;
  error: string | null;
}) {
  const [selectedId, setSelectedId] = useState(templates[0]?.id || "");
  const selected = templates.find((template) => template.id === selectedId) || templates[0];
  const variables = selected ? extractVariables(selected.body_text) : [];
  const [params, setParams] = useState<Record<string, string>>({});
  const [scheduleOpen, setScheduleOpen] = useState(false);

  useEffect(() => {
    if (!selected) return;
    setParams(
      Object.fromEntries(
        extractVariables(selected.body_text).map((key) => [key, selected.samples?.[key] || ""])
      )
    );
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const complete = Boolean(selected) && variables.every((key) => params[key]?.trim());

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-6">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] px-5 py-4">
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#6b7f1a]">
              <Sparkles size={12} /> Approved templates
            </p>
            <h2 className="mt-1 text-[18px] font-semibold tracking-[-0.035em] text-[var(--ink)]">
              Reopen the conversation
            </h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--muted)]">
              Templates can be sent outside the 24-hour window. A reply reopens free-form messaging.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close template picker"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-[var(--ink)]"
          >
            <X size={16} />
          </button>
        </div>

        <div className="inbox-scroll flex-1 overflow-y-auto p-5">
          {templates.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--line)] p-6 text-center text-[12px] text-[var(--muted)]">
              No approved templates yet. Create one in Templates and wait for Meta approval.
            </div>
          ) : (
            <>
              <label className="block">
                <span className="mb-1.5 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
                  Template
                </span>
                <select
                  value={selectedId}
                  onChange={(event) => setSelectedId(event.target.value)}
                  className="input h-10 w-full"
                >
                  {templates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name} · {template.language}
                    </option>
                  ))}
                </select>
              </label>

              {selected ? (
                <div className="mt-4 rounded-2xl bg-[#f7f7f2] p-4">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">
                    {selected.category} · {selected.header_type}
                  </p>
                  <p className="mt-2 whitespace-pre-wrap text-[12.5px] leading-relaxed text-[var(--ink)]">
                    {previewBody(selected.body_text, params)}
                  </p>
                  {selected.footer_text ? (
                    <p className="mt-2 text-[10.5px] text-[var(--muted)]">{selected.footer_text}</p>
                  ) : null}
                </div>
              ) : null}

              {variables.length > 0 ? (
                <div className="mt-4 space-y-3">
                  {variables.map((key) => (
                    <label key={key} className="block">
                      <span className="mb-1.5 block font-mono text-[10.5px] text-[var(--muted)]">
                        {"{{" + key + "}}"}
                      </span>
                      <input
                        value={params[key] || ""}
                        onChange={(event) =>
                          setParams((current) => ({ ...current, [key]: event.target.value }))
                        }
                        className="input h-10 w-full"
                        placeholder={"Value for " + key}
                      />
                    </label>
                  ))}
                </div>
              ) : null}

              {selected && ["IMAGE", "VIDEO", "DOCUMENT"].includes(selected.header_type) ? (
                <p className="mt-4 text-[10.5px] leading-relaxed text-[var(--muted)]">
                  This template uses its approved {selected.header_type.toLowerCase()} header media.
                </p>
              ) : null}

              {error ? (
                <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] leading-relaxed text-rose-700">
                  {error}
                </div>
              ) : null}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--line)] px-5 py-4">
          <button type="button" onClick={onClose} disabled={busy} className="btn btn-ghost">
            Cancel
          </button>
          <button
            type="button"
            disabled={!complete || busy}
            onClick={() => selected && setScheduleOpen(true)}
            className="btn btn-ghost"
            title="Schedule this template"
          >
            <CalendarClock size={14} /> Schedule
          </button>
          <button
            type="button"
            disabled={!complete || busy}
            onClick={() => selected && onSend(selected.id, params)}
            className="btn btn-primary"
          >
            <Send size={14} /> {busy ? "Sending…" : "Send template"}
          </button>
        </div>
      </div>

      {scheduleOpen && selected ? (
        <ScheduleDialog
          open={scheduleOpen}
          onClose={() => setScheduleOpen(false)}
          title="Schedule WhatsApp template"
          kind="whatsapp.message"
          payload={{ to: phone, type: "template", templateId: selected.id, params }}
          defaultName={selected.name + " · " + phone}
          allowRecurrence
          onCreated={(schedule) => {
            setScheduleOpen(false);
            onScheduled?.(String(schedule.name || selected.name));
            onClose();
          }}
        />
      ) : null}
    </div>
  );
}
