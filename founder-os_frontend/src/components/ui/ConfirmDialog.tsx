"use client";

import React from "react";
import { OverlayPortal, OVERLAY_Z } from "./Overlay";

/**
 * In-house confirmation dialog (replaces native window.confirm). Overlay +
 * centered card, danger-styled confirm button. Renders nothing when closed.
 * Portaled: an animated page root would otherwise trap it under sticky chrome.
 */
export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = true,
  busy = false,
  confirmDisabled = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  /** Blocks Confirm until the caller's own required fields are filled. */
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <OverlayPortal>
    <div
      className={`fixed inset-0 ${OVERLAY_Z} flex items-center justify-center bg-black/50 backdrop-blur-sm p-4`}
      onClick={(e) => { e.stopPropagation(); onCancel(); }}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-start gap-3">
          <div className={`shrink-0 w-9 h-9 rounded-xl flex items-center justify-center ${danger ? "bg-rose-500/10 text-rose-500 dark:text-rose-400" : "bg-indigo-500/10 text-indigo-400"}`}>
            {danger ? "⚠" : "ℹ"}
          </div>
          <div className="min-w-0">
            <h4 className="font-bold text-zinc-900 dark:text-white">{title}</h4>
            <div className="text-sm text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">{message}</div>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button
            onClick={onCancel}
            disabled={busy}
            className="px-4 py-2 text-sm rounded-lg bg-zinc-100 dark:bg-zinc-800 font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            onClick={onConfirm}
            disabled={busy || confirmDisabled}
            className={`px-4 py-2 text-sm rounded-lg font-semibold text-white disabled:opacity-50 ${
              danger ? "bg-rose-600 hover:bg-rose-500" : "bg-indigo-600 hover:bg-indigo-500"
            }`}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
    </OverlayPortal>
  );
}