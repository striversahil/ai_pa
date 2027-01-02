"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { AuthUserMe, canView } from "./permissions";
import { startViewAs, stopViewAs } from "@/api/auth-view-as";
import { useLiveEvent } from "@/hooks/useLiveData";

interface AuthContextValue {
  me: AuthUserMe | null;
  loading: boolean;
  login: () => void;
  logout: () => void;
  canView: (viewOrSlug: string) => boolean;
  refresh: () => void;
  /** Root "view as": true when the current identity is an impersonation. */
  isViewingAs: boolean;
  viewAsBusy: boolean;
  enterViewAs: (userId: string) => Promise<void>;
  exitViewAs: () => Promise<void>;
  /** Non-null when HR has deactivated this employee (server-enforced). */
  inactiveMessage: string | null;
  /** Friendly auth notice (e.g. rate limited) shown on the login screen. */
  authNotice: string | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<AuthUserMe | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewAsBusy, setViewAsBusy] = useState(false);
  const [inactiveMessage, setInactiveMessage] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const pre = typeof window !== "undefined"
        ? ((window as any).__fosPreload?.auth as Promise<{
            ok: boolean; status: number; body: any;
          } | undefined>)
        : undefined;
      if (pre) {
        delete (window as any).__fosPreload.auth;
        const preloaded = await pre;
        if (preloaded) {
          const body = preloaded.body;
          if (preloaded.ok && body?.user) {
            setInactiveMessage(null);
            setAuthNotice(null);
            setMe(body as AuthUserMe);
            return;
          }
          if (preloaded.status === 403 && body?.code === "EMPLOYEE_INACTIVE") {
            setInactiveMessage(String(body?.error || "Your employee account is inactive in HR."));
            setAuthNotice(null);
            setMe(null);
            return;
          }
          if (preloaded.status === 401) {
            setInactiveMessage(null);
            setAuthNotice(null);
            setMe(null);
            return;
          }
          if (preloaded.status === 429) {
            setInactiveMessage(null);
            setAuthNotice(String(body?.error || "Too many requests — please wait a moment and try again."));
            setMe(null);
            return;
          }
          // Network/5xx: fall through to one normal fetch.
        }
      }
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        setInactiveMessage(null);
        setAuthNotice(null);
        setMe(await res.json());
      } else {
        const body = await res.json().catch(() => null);
        if (res.status === 403 && body?.code === "EMPLOYEE_INACTIVE") {
          setInactiveMessage(String(body?.error || "Your employee account is inactive in HR."));
          setAuthNotice(null);
        } else {
          setInactiveMessage(null);
          setAuthNotice(res.status === 429
            ? String(body?.error || "Too many requests — please wait a moment and try again.")
            : null);
        }
        setMe(null);
      }
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // HR deactivation/reactivation is enforced server-side; when HR saves an
  // employee, re-check /api/auth/me so an open tab moves to the blocked screen
  // (or back in) immediately.
  useLiveEvent((e) => {
    if (e?.type === "human-resources") void refresh();
  });

  const login = useCallback(() => {
    window.location.href = "/api/auth/google";
  }, []);

  const logout = useCallback(async () => {
    // Never leave an impersonation open behind a logout.
    await fetch("/api/auth/view-as", { method: "DELETE" }).catch(() => {});
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    setInactiveMessage(null);
    setAuthNotice(null);
    setMe(null);
  }, []);

  /** Root only (the server enforces it). Read-only: the API refuses writes
   *  while the overlay is active, so nothing here can mutate the target. */
  const enterViewAs = useCallback(async (userId: string) => {
    setViewAsBusy(true);
    try {
      await startViewAs(userId);
      await refresh();
    } finally {
      setViewAsBusy(false);
    }
  }, [refresh]);

  const exitViewAs = useCallback(async () => {
    setViewAsBusy(true);
    try {
      await stopViewAs();
      await refresh();
    } finally {
      setViewAsBusy(false);
    }
  }, [refresh]);

  const canViewFn = useCallback((viewOrSlug: string) => canView(me, viewOrSlug), [me]);

  return (
    <AuthContext.Provider
      value={{
        me,
        loading,
        login,
        logout,
        canView: canViewFn,
        refresh,
        isViewingAs: !!me?.actingAs,
        viewAsBusy,
        enterViewAs,
        exitViewAs,
        inactiveMessage,
        authNotice,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
