"use client";

import { useEffect, useRef, useState } from "react";
import { getCountryCallingCode, type CountryCode } from "libphonenumber-js";
import { Info, Loader2, MessageSquarePlus, Phone, Sparkles, UserRound, X } from "lucide-react";

export function NewChatDialog({
  open,
  onClose,
  onSubmit,
  busy,
  error,
  defaultCountry,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (phone: string, name: string) => void;
  busy: boolean;
  error: string | null;
  defaultCountry: string;
}) {
  const phoneRef = useRef<HTMLInputElement>(null);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  let callingCode = "";
  try {
    callingCode = getCountryCallingCode(defaultCountry.toUpperCase() as CountryCode);
  } catch {
    callingCode = "";
  }

  useEffect(() => {
    if (!open) return;
    setPhone("");
    setName("");
    const timer = window.setTimeout(() => phoneRef.current?.focus(), 60);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-6" role="presentation" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-chat-title"
        className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] px-5 py-4">
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#6b7f1a]">
              <MessageSquarePlus size={12} /> New conversation
            </p>
            <h2 id="new-chat-title" className="mt-1 text-[19px] font-semibold tracking-[-0.04em] text-[var(--ink)]">
              Message a new number
            </h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--muted)]">
              Start with an approved template. The 24-hour free-form window opens only after they reply.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close new chat"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-[var(--ink)]"
          >
            <X size={16} />
          </button>
        </div>

        <form
          className="space-y-4 px-5 py-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && phone.trim()) onSubmit(phone, name);
          }}
        >
          <label className="block">
            <span className="label">WhatsApp number</span>
            <div className="relative">
              <Phone size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                ref={phoneRef}
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                className="input mono pl-9"
                placeholder={callingCode ? "+" + callingCode + " 98765 43210" : "+1 415 555 0132"}
                inputMode="tel"
                autoComplete="off"
                required
              />
            </div>
            <p className="hint mt-1.5">
              Include the country code. Numbers without one use your default region ({defaultCountry.toUpperCase()}).
            </p>
          </label>

          <label className="block">
            <span className="label">Contact name <span className="font-normal text-slate-400">(optional)</span></span>
            <div className="relative">
              <UserRound size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="input pl-9"
                placeholder="e.g. Priya Menon"
                maxLength={80}
                autoComplete="off"
              />
            </div>
          </label>

          <div className="flex items-start gap-2 rounded-xl border border-[#d9ff57]/70 bg-[var(--brand-soft)] px-3.5 py-3">
            <Sparkles size={14} className="mt-0.5 shrink-0 text-[#596b13]" />
            <p className="text-[10.5px] leading-relaxed text-[#4b5d12]">
              You can only send free-form text within 24 hours of their last reply. Outside that window, use an
              approved template to reopen the chat.
            </p>
          </div>

          {error ? (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-rose-700">
              <Info size={13} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 border-t border-[var(--line)] pt-4">
            <button type="button" onClick={onClose} disabled={busy} className="btn btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={busy || !phone.trim()} className="btn btn-primary">
              {busy ? <Loader2 size={14} className="animate-spin" /> : <MessageSquarePlus size={14} />}
              {busy ? "Opening..." : "Start chat"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
