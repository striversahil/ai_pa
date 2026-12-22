// lib/app-update.ts — controlled client updates + unsaved-work protection.
//
// Deploying new code and forcing tabs to adopt it are separate events:
//   - the app polls /api/app-version (and receives an EventHub app-update
//     nudge), never reloads a visible tab on its own, and shows a banner;
//   - a hidden clean tab or a clean idle tab may apply automatically;
//   - forms register unsaved work, writes in flight are counted, and
//     beforeunload guards dirty pages; "Reload anyway" is an explicit choice.
import {
  CURRENT_APP_VERSION,
  CURRENT_BUILD_ID,
  fetchAppVersion,
  isVersionOlder,
  type AppVersionInfo,
} from '@/api/app-version';

export interface AppUpdateSnapshot {
  latest: AppVersionInfo | null;
  available: boolean;
  mandatory: boolean;
  chunkError: boolean;
  dirty: boolean;
  dirtyCount: number;
  inFlight: number;
  postponed: boolean;
  warning: boolean;
}

const POLL_MS = 60_000;
const CHECK_THROTTLE_MS = 10_000;
const IDLE_MS = 10 * 60_000;
const POSTPONE_MS = 10 * 60_000;
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const dirtySources = new Map<string, boolean>();
let inFlightWrites = 0;
let latestVersion: AppVersionInfo | null = null;
let mandatory = false;
let chunkError = false;
let warning = false;
let postponedUntil = 0;
let reloading = false;
let checking = false;
let lastCheckAt = 0;
let installed = false;
let fetchPatched = false;
let lastActivityAt = Date.now();
const listeners = new Set<() => void>();

function snapshot(): AppUpdateSnapshot {
  const available = !!latestVersion && latestVersion.buildId !== CURRENT_BUILD_ID;
  const dirtyCount = [...dirtySources.values()].filter(Boolean).length;
  return {
    latest: latestVersion,
    available,
    mandatory: available && mandatory,
    chunkError,
    dirty: dirtyCount > 0,
    dirtyCount,
    inFlight: inFlightWrites,
    postponed: Date.now() < postponedUntil,
    warning,
  };
}
let currentSnapshot: AppUpdateSnapshot = snapshot();

function emit() {
  currentSnapshot = snapshot();
  for (const fn of [...listeners]) {
    try { fn(); } catch { /* a subscriber must never break updates */ }
  }
}

export function getUpdateSnapshot(): AppUpdateSnapshot {
  return currentSnapshot;
}

export function subscribeAppUpdate(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setUnsavedWork(id: string, dirty: boolean): void {
  const had = dirtySources.get(id) === true;
  if (dirty === had) return;
  if (dirty) dirtySources.set(id, true);
  else dirtySources.delete(id);
  emit();
}

export function hasUnsavedWork(): boolean {
  return dirtySources.size > 0 || inFlightWrites > 0;
}

export function canReloadSafely(): boolean {
  return !reloading && !hasUnsavedWork();
}

export function isChunkErrorMessage(message: string): boolean {
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
    String(message || ''),
  );
}

export function reportChunkError(): void {
  chunkError = true;
  void checkForUpdate(true);
  emit();
}

function beginWrite() {
  inFlightWrites += 1;
  emit();
}

function endWrite() {
  inFlightWrites = Math.max(0, inFlightWrites - 1);
  emit();
}

function patchFetch() {
  if (fetchPatched || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  fetchPatched = true;
  const orig = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const sameOrigin = rawUrl.startsWith('/') || rawUrl.startsWith(window.location.origin);
    const apiCall = sameOrigin && rawUrl.includes('/api/');
    const mutating = apiCall && MUTATING.has(method);
    if (mutating) beginWrite();
    try {
      if (!apiCall) return await orig(input as any, init);
      let nextInput: any = input;
      let nextInit: RequestInit | undefined = init;
      const headers = new Headers(
        init?.headers || (input instanceof Request ? input.headers : undefined),
      );
      if (!headers.has('X-App-Build')) headers.set('X-App-Build', CURRENT_BUILD_ID);
      if (input instanceof Request) {
        nextInput = new Request(input, { ...(init || {}), headers });
        nextInit = undefined;
      } else {
        nextInit = { ...(init || {}), headers };
      }
      return await orig(nextInput, nextInit);
    } finally {
      if (mutating) endWrite();
    }
  };
}

function onBeforeUnload(e: BeforeUnloadEvent) {
  if (reloading || !hasUnsavedWork()) return;
  e.preventDefault();
  e.returnValue = '';
}

function noteActivity() {
  lastActivityAt = Date.now();
}

function installOnce() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  patchFetch();
  window.addEventListener('beforeunload', onBeforeUnload);
  for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll', 'input']) {
    window.addEventListener(ev, noteActivity, { passive: true });
  }
  window.addEventListener('unhandledrejection', (e) => {
    const msg = String((e as PromiseRejectionEvent).reason?.message || (e as PromiseRejectionEvent).reason || '');
    if (isChunkErrorMessage(msg)) reportChunkError();
  });
}

function applyLatest(latest: AppVersionInfo | null) {
  if (!latest) return;
  if (latest.buildId === CURRENT_BUILD_ID) {
    latestVersion = null;
    mandatory = false;
    chunkError = false;
  } else {
    latestVersion = latest;
    mandatory = latest.mandatory === true || (!!latest.minVersion && isVersionOlder(CURRENT_APP_VERSION, latest.minVersion));
  }
  emit();
}

export async function checkForUpdate(force = false): Promise<void> {
  if (typeof window === 'undefined') return;
  if (checking) return;
  const now = Date.now();
  if (!force && now - lastCheckAt < CHECK_THROTTLE_MS) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  checking = true;
  lastCheckAt = now;
  try {
    const latest = await fetchAppVersion();
    applyLatest(latest);
  } finally {
    checking = false;
  }
}

export function postponeUpdate(): void {
  postponedUntil = Date.now() + POSTPONE_MS;
  warning = false;
  emit();
}

export function clearUpdateWarning(): void {
  warning = false;
  emit();
}

/** Reload into the waiting/new deployment. Never runs while visible and dirty
 *  unless `force` is the user's explicit "Reload anyway" choice. */
export async function applyUpdate(force = false): Promise<boolean> {
  if (typeof window === 'undefined' || reloading) return false;
  if (!force && !canReloadSafely()) {
    warning = true;
    emit();
    return false;
  }
  reloading = true;
  warning = false;
  emit();
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg?.waiting) reg.waiting.postMessage('SKIP_WAITING');
  } catch { /* no SW: plain reload still picks up the new shell */ }
  window.location.reload();
  return true;
}

function maybeAutoApply() {
  const snap = snapshot();
  const pending = snap.available || snap.chunkError;
  if (!pending || !canReloadSafely()) return;
  if (snap.available && snap.postponed) return;
  if (typeof document !== 'undefined' && document.hidden) {
    void applyUpdate(true);
    return;
  }
  if (Date.now() - lastActivityAt >= IDLE_MS) void applyUpdate(true);
}

export function startAppUpdateWatcher(): () => void {
  if (typeof window === 'undefined') return () => {};
  installOnce();
  void checkForUpdate(true);
  const poll = window.setInterval(() => {
    if (document.hidden) return;
    void checkForUpdate();
  }, POLL_MS);
  const idle = window.setInterval(maybeAutoApply, 30_000);
  const onVisible = () => {
    if (document.hidden) {
      maybeAutoApply();
      return;
    }
    void checkForUpdate(true);
    emit();
  };
  const onOnline = () => { void checkForUpdate(true); };
  const onFocus = () => { void checkForUpdate(); };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onOnline);
  window.addEventListener('focus', onFocus);
  return () => {
    window.clearInterval(poll);
    window.clearInterval(idle);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', onOnline);
    window.removeEventListener('focus', onFocus);
  };
}
