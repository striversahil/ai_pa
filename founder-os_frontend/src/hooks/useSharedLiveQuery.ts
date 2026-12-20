"use client";

// Shared live query — ONE cached request per key, fanned out to every mounted
// hook that asks for it. useLiveQuery still owns one-off component queries;
// this is for cross-screen data (workspaces, channels/unread, org/region
// catalogs) that several hooks used to fetch independently on the same mount.
//
// Keeps the useLiveQuery contract: first-paint loading vs background
// refreshing, newest response wins, live-event debounce (1.5s), optional poll
// safety net, hidden-tab work deferred to visibilitychange, and surgical
// setData for optimistic writes. Entries survive unmount briefly so returning
// to a view paints from memory and revalidates behind `refreshing`.
import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { isLiveSocketHealthy, subscribeLive, type LiveEvent, type LiveQueryResult, type UseLiveQueryOptions } from "./useLiveData";

interface Snapshot<T> {
  data: T | null;
  loading: boolean;
  refreshing: boolean;
  error: unknown;
}

export interface UseSharedLiveQueryOptions extends UseLiveQueryOptions {
  /** Skip the mount revalidation when the cached copy is younger than this. */
  staleMs?: number;
}

const REFRESH_DEBOUNCE_MS = 1500;
const FETCH_TIMEOUT_MS = 30_000;
const DEFAULT_STALE_MS = 5_000;

class SharedQuery<T> {
  snapshot: Snapshot<T> = { data: null, loading: true, refreshing: false, error: null };
  private listeners = new Set<() => void>();
  get active(): boolean {
    return this.listeners.size > 0;
  }
  private fetcher: () => Promise<T> = () => Promise.reject(new Error("no fetcher"));
  private events: UseLiveQueryOptions["events"];
  private clearOnError = false;
  private timeoutMs = FETCH_TIMEOUT_MS;
  private pollMs: number | undefined;
  private staleMs = DEFAULT_STALE_MS;
  private seq = 0;
  private inFlight: Promise<void> | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private liveUnsub: (() => void) | null = null;
  private visHandler: (() => void) | null = null;
  private started = false;
  private dirty = false;
  private lastFetchedAt = 0;

  configure(opts: {
    fetcher: () => Promise<T>;
    events?: UseLiveQueryOptions["events"];
    clearOnError?: boolean;
    timeoutMs?: number;
    pollMs?: number;
    staleMs?: number;
  }): void {
    this.fetcher = opts.fetcher;
    this.events = opts.events;
    this.clearOnError = !!opts.clearOnError;
    this.timeoutMs = opts.timeoutMs ?? FETCH_TIMEOUT_MS;
    this.staleMs = opts.staleMs ?? DEFAULT_STALE_MS;
    const nextPoll = opts.pollMs;
    if (this.pollMs !== nextPoll) {
      this.pollMs = nextPoll;
      if (this.started) this.restartPoll();
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    this.start();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.stop();
    };
  }

  private notify(): void {
    for (const l of this.listeners) l();
  }

  private setSnapshot(next: Snapshot<T>): void {
    this.snapshot = next;
    this.notify();
  }

  private start(): void {
    if (this.started) return;
    this.started = true;
    this.liveUnsub = subscribeLive(this.onLive);
    if (typeof document !== "undefined") {
      this.visHandler = () => {
        if (document.hidden || !this.dirty) return;
        this.dirty = false;
        void this.run(false);
      };
      document.addEventListener("visibilitychange", this.visHandler);
    }
    this.restartPoll();
    const hasData = this.snapshot.data !== null;
    const fresh = hasData && Date.now() - this.lastFetchedAt < this.staleMs;
    if (fresh) {
      if (this.snapshot.loading) this.setSnapshot({ ...this.snapshot, loading: false });
      return;
    }
    if (hasData && this.snapshot.loading) this.setSnapshot({ ...this.snapshot, loading: false });
    void this.run(!hasData);
  }

  private stop(): void {
    this.started = false;
    this.liveUnsub?.();
    this.liveUnsub = null;
    if (this.visHandler && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.visHandler);
    }
    this.visHandler = null;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  private restartPoll(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (!this.pollMs || this.pollMs <= 0) return;
    this.pollTimer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (isLiveSocketHealthy()) return;
      this.schedule(0);
    }, this.pollMs);
  }

  private onLive = (e: LiveEvent): void => {
    const matcher = this.events;
    const matches = Array.isArray(matcher)
      ? matcher.includes(e.type)
      : typeof matcher === "function"
        ? matcher(e)
        : true;
    if (!matches) return;
    if (typeof document !== "undefined" && document.hidden) {
      this.dirty = true;
      return;
    }
    this.schedule(REFRESH_DEBOUNCE_MS);
  };

  private schedule(delayMs: number): void {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      void this.run(false);
    }, delayMs);
  }

  run(force: boolean): Promise<void> {
    if (!force && this.inFlight) return this.inFlight;
    const id = ++this.seq;
    if (force || this.snapshot.data === null) {
      this.setSnapshot({ ...this.snapshot, loading: true });
    } else {
      this.setSnapshot({ ...this.snapshot, refreshing: true });
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`Request timed out after ${this.timeoutMs / 1000}s — retrying`)),
        this.timeoutMs,
      );
    });
    const job = Promise.race([this.fetcher(), timeout])
      .then((data) => {
        if (id !== this.seq) return;
        this.lastFetchedAt = Date.now();
        this.setSnapshot({ data, loading: false, refreshing: false, error: null });
      })
      .catch((error) => {
        if (id !== this.seq) return;
        this.setSnapshot({
          data: this.clearOnError ? null : this.snapshot.data,
          loading: false,
          refreshing: false,
          error,
        });
      })
      .finally(() => {
        if (timer) clearTimeout(timer);
        if (id === this.seq) this.inFlight = null;
      });
    this.inFlight = job;
    return job;
  }

  setData(value: SetStateAction<T | null>): void {
    const next = typeof value === "function"
      ? (value as (prev: T | null) => T | null)(this.snapshot.data)
      : value;
    this.setSnapshot({ ...this.snapshot, data: next });
  }
}

const entries = new Map<string, SharedQuery<unknown>>();
const MAX_CACHED_QUERIES = 64;

function entryFor<T>(key: string): SharedQuery<T> {
  let e = entries.get(key) as SharedQuery<T> | undefined;
  if (!e) {
    // Keep the cache bounded: drop the oldest entry with no mounted consumer
    // (per-staff/query keys must not accumulate forever in a long session).
    if (entries.size >= MAX_CACHED_QUERIES) {
      for (const [k, v] of entries) {
        if (!v.active) { entries.delete(k); break; }
      }
    }
    e = new SharedQuery<T>();
    entries.set(key, e as SharedQuery<unknown>);
  }
  return e;
}

export function useSharedLiveQuery<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: UseSharedLiveQueryOptions = {},
): LiveQueryResult<T> {
  const entry = entryFor<T>(key);
  entry.configure({
    fetcher,
    events: options.events,
    clearOnError: options.clearOnError,
    timeoutMs: options.timeoutMs,
    pollMs: options.pollMs,
    staleMs: options.staleMs,
  });
  const [, setTick] = useState(0);
  useEffect(() => {
    // A cached snapshot may have changed between render and subscribe.
    setTick((n) => n + 1);
    return entry.subscribe(() => setTick((n) => n + 1));
  }, [entry]);
  const refresh = useCallback(() => {
    void entry.run(false);
  }, [entry]);
  const setData = useCallback<Dispatch<SetStateAction<T | null>>>((value) => {
    entry.setData(value);
  }, [entry]);
  return { ...entry.snapshot, refresh, setData };
}
