"use client";

import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from "react";
import { rememberForm } from '@/integrations/workflow-starts';
import { AuthUserMe, canView } from "./permissions";
import { startViewAs, stopViewAs } from "@/api/auth-view-as";
import { useLiveEvent } from "@/hooks/useLiveData";

/** Background access revalidation is throttled: an HR access change (employee
 *  active/loginEmail change) should refresh the UI, but a burst of events or
 *  many tabs must never storm /api/auth/me. The server gate enforces inactivity
 *  on every API request regardless. */
const BACKGROUND_REFRESH_MS = 30_000;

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
  /** Friendly transient notice (e.g. rate limited / session check failed). */
  authNotice: string | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function errorNotice(body: any, fallback: string): string {
  return String(body?.error || fallback);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<AuthUserMe | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewAsBusy, setViewAsBusy] = useState(false);
  const [inactiveMessage, setInactiveMessage] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const meRef = useRef<AuthUserMe | null>(null);
  meRef.current = me;

  const inFlight = useRef<Promise<void> | null>(null);
  const backgroundTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastBackgroundAt = useRef(0);
  const pendingBackground = useRef(false);

  const applyMe = useCallback((next: AuthUserMe | null) => {
    meRef.current = next;
    setMe(next);
  }, []);

  const loadAuth = useCallback(async () => {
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
            applyMe(body as AuthUserMe);
            return;
          }
          if (preloaded.status === 403 && body?.code === "EMPLOYEE_INACTIVE") {
            setInactiveMessage(String(body?.error || "Your employee account is inactive in HR."));
            setAuthNotice(null);
            applyMe(null);
            return;
          }
          if (preloaded.status === 401) {
            setInactiveMessage(null);
            setAuthNotice(null);
            applyMe(null);
            return;
          }
          if (preloaded.status === 429) {
            // Transient rate limit: never drop an already valid session; on a
            // first load show a retryable notice instead of a false login page.
            if (!meRef.current) {
              setInactiveMessage(null);
              setAuthNotice(errorNotice(body, "Too many requests — please wait a moment and try again."));
            }
            return;
          }
          // Network/5xx: fall through to one normal fetch.
        }
      }
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        setInactiveMessage(null);
        setAuthNotice(null);
        applyMe(await res.json());
        return;
      }
      const body = await res.json().catch(() => null);
      if (res.status === 403 && body?.code === "EMPLOYEE_INACTIVE") {
        setInactiveMessage(String(body?.error || "Your employee account is inactive in HR."));
        setAuthNotice(null);
        applyMe(null);
        return;
      }
      if (res.status === 401) {
        setInactiveMessage(null);
        setAuthNotice(null);
        applyMe(null);
        return;
      }
      // 429 / 5xx / other transient errors: keep an existing session. Only a
      // first load (no known user) needs a visible retryable notice.
      if (!meRef.current) {
        setInactiveMessage(null);
        setAuthNotice(res.status === 429
          ? errorNotice(body, "Too many requests — please wait a moment and try again.")
          : "Session check failed — please retry.");
      }
    } catch {
      // Network failure is not a logout: keep the current session/user.
      if (!meRef.current) {
        setInactiveMessage(null);
        setAuthNotice("Session check failed — check your connection and retry.");
      }
    } finally {
      setLoading(false);
    }
  }, [applyMe]);

  const loadAuthRef = useRef(loadAuth);
  loadAuthRef.current = loadAuth;

  /** Single-flight: concurrent callers share one /api/auth/me request. */
  const refresh = useCallback((): Promise<void> => {
    if (inFlight.current) return inFlight.current;
    const p = loadAuthRef.current().catch(() => undefined);
    inFlight.current = p;
    void p.finally(() => { if (inFlight.current === p) inFlight.current = null; });
    return p;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const scheduleBackgroundRefresh = useCallback(() => {
    if (!meRef.current) return;
    const now = Date.now();
    const wait = Math.max(0, BACKGROUND_REFRESH_MS - (now - lastBackgroundAt.current));
    if (wait === 0) {
      lastBackgroundAt.current = now;
      void refresh();
      return;
    }
    if (backgroundTimer.current) return;
    backgroundTimer.current = setTimeout(() => {
      backgroundTimer.current = null;
      if (typeof document !== "undefined" && document.hidden) {
        pendingBackground.current = true;
        return;
      }
      lastBackgroundAt.current = Date.now();
      void refresh();
    }, wait);
  }, [refresh]);

  useEffect(() => {
    const onVisibility = () => {
      if (typeof document === "undefined" || document.hidden) return;
      if (!pendingBackground.current) return;
      pendingBackground.current = false;
      scheduleBackgroundRefresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (backgroundTimer.current) {
        clearTimeout(backgroundTimer.current);
        backgroundTimer.current = null;
      }
    };
  }, [scheduleBackgroundRefresh]);

  // HR deactivation/reactivation is enforced server-side; only access-affecting
  // roster saves carry `accessChanged: true` on the live event, so attendance /
  // field-logger / task writes never trigger an auth refresh storm.
  useLiveEvent((e) => {
    if (e?.type !== "human-resources" || e?.accessChanged !== true) return;
    if (typeof document !== "undefined" && document.hidden) {
      pendingBackground.current = true;
      return;
    }
    scheduleBackgroundRefresh();
  });

  const login = useCallback(() => {
    rememberForm();
    window.location.href = "/api/auth/google";
  }, []);

  const logout = useCallback(async () => {
    // Never leave an impersonation open behind a logout.
    await fetch("/api/auth/view-as", { method: "DELETE" }).catch(() => {});
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    setInactiveMessage(null);
    setAuthNotice(null);
    applyMe(null);
  }, [applyMe]);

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
