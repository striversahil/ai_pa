"use client";

// Shown when HR has deactivated the signed-in employee. The server blocks
// every API route while inactive; this screen gives the person a clear reason
// and a way to sign out.
import React from "react";

export default function AccountDeactivatedScreen({ message, onLogout }: {
  message: string;
  onLogout: () => void;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] p-4">
      <div className="w-full max-w-md rounded-[var(--radius-card)] border border-[var(--border-card)] bg-[var(--bg-card)] p-8 text-center shadow-[var(--shadow-soft)]">
        <div className="mb-3 text-3xl">🔒</div>
        <h1 className="font-heading text-page-title tracking-tight text-[var(--text-primary)]">Account deactivated</h1>
        <p className="mt-2 text-label text-[var(--text-secondary)]">{message}</p>
        <p className="mt-2 text-caption text-[var(--text-tertiary)]">
          Your dashboard access is paused until HR reactivates your employee record. Contact HR if this is a mistake.
        </p>
        <button
          type="button"
          onClick={onLogout}
          className="mt-6 w-full rounded-[var(--radius-control)] border border-[var(--border-card)] bg-[var(--bg-card)] px-5 py-2.5 text-label font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-sunken)]"
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
