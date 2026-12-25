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
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<AuthUserMe | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewAsBusy, setViewAsBusy] = useState(false);
  const [inactiveMessage, setInactiveMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const pre = typeof window !== "undefined"
        ? ((window as any).__fosPreload?.auth as Promise<AuthUserMe | null> | undefined)
        : undefined;
      if (pre) {
        delete (window as any).__fosPreload.auth;
        const preloaded = await pre;
        if (preloaded) {
          setInactiveMessage(null);
          setMe(preloaded);
          return;
        }
        // Null means 401 OR a 403 EMPLOYEE_INACTIVE — fetch once to tell them apart.
      }
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        setInactiveMessage(null);
        setMe(await res.json());
      } else {
        const body = await res.json().catch(() => null);
        if (res.status === 403 && body?.code === "EMPLOYEE_INACTIVE") {
          setInactiveMessage(String(body?.error || "Your employee account is inactive in HR."));
        } else {
          setInactiveMessage(null);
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
