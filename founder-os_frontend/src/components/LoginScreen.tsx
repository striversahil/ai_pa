"use client";

import React from "react";
import { useAuth } from "@/auth/AuthContext";
import { setDeviceMode } from "@/attendance/storage";

export default function LoginScreen() {
  const { login, loading, authNotice, refresh } = useAuth();
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] p-4">
      <div className="w-full max-w-md rounded-[var(--radius-card)] border border-[var(--border-card)] bg-[var(--bg-card)] p-8 text-center shadow-[var(--shadow-soft)]">
        <div className="mb-3 text-3xl">🏭</div>
        <h1 className="font-heading text-page-title tracking-tight text-[var(--text-primary)]">Brindavan HQ</h1>
        <p className="mt-1.5 mb-7 text-label text-[var(--text-secondary)]">
          Your workspace awaits. Sign in to continue.
        </p>
        <button
          onClick={login}
          disabled={loading}
          className="flex w-full items-center justify-center gap-3 rounded-[var(--radius-control)] border border-[var(--border-card)] bg-[var(--bg-card)] px-5 py-3 text-label font-semibold text-[var(--text-primary)] shadow-[var(--shadow-soft)] transition-colors hover:border-[var(--color-zinc-400)] hover:bg-[var(--surface-sunken)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <svg className="h-5 w-5" viewBox="0 0 48 48">
            <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.9 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.3 6.1 29.4 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.3-.4-3.5z"/>
            <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.3 6.1 29.4 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
            <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.1-11.3-7.6l-6.5 5C9.5 39.6 16.2 44 24 44z"/>
            <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C39.9 35.6 44 30.3 44 24c0-1.3-.1-2.3-.4-3.5z"/>
          </svg>
          {loading ? "Checking session…" : "Sign in with Google"}
        </button>
        {authNotice ? (
          <div role="alert" className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-caption font-semibold text-amber-700 dark:text-amber-300">
            <p>{authNotice}</p>
            <button
              type="button"
              onClick={() => refresh()}
              className="mt-1.5 rounded-md border border-amber-500/40 bg-white/50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-white/80 dark:bg-transparent dark:text-amber-200"
            >
              Retry session check
            </button>
          </div>
        ) : null}
        <p className="mt-5 text-caption text-[var(--text-tertiary)]">
          Access is restricted to authorized Google accounts.
        </p>
        {/* The punch surface is not a page of its own: this turns the same app
            into the employee's phone, paired with a code from HR → Attendance. */}
        <button
          type="button"
          onClick={() => { setDeviceMode(true); window.location.reload(); }}
          className="mt-3 text-caption text-[var(--text-tertiary)] underline hover:text-[var(--text-primary)]"
        >
          Check in / check out on this phone
        </button>
      </div>
    </div>
  );
}
