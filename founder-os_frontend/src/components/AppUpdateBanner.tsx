"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { APP_UPDATE_EVENT, CURRENT_BUILD_ID } from "@/api/app-version";
import { subscribeLive } from "@/hooks/useLiveData";
import {
  applyUpdate,
  checkForUpdate,
  clearUpdateWarning,
  getUpdateSnapshot,
  postponeUpdate,
  startAppUpdateWatcher,
  subscribeAppUpdate,
  type AppUpdateSnapshot,
} from "@/lib/app-update";

/** Non-blocking deployment banner. Visible tabs never reload themselves; the
 *  user chooses Update now / Later. Dirty work is called out explicitly. */
export default function AppUpdateBanner() {
  const [snap, setSnap] = useState<AppUpdateSnapshot>(() => getUpdateSnapshot());

  useEffect(() => {
    const sync = () => setSnap(getUpdateSnapshot());
    const unsub = subscribeAppUpdate(sync);
    const stopWatcher = startAppUpdateWatcher();
    const unsubLive = subscribeLive((e) => {
      if (e.type === APP_UPDATE_EVENT) void checkForUpdate(true);
    });
    sync();
    return () => {
      unsub();
      stopWatcher();
      unsubLive();
    };
  }, []);

  const pending = snap.available || snap.chunkError;
  if (!pending) return null;

  const busy = snap.dirty || snap.inFlight > 0;
  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-4 right-4 z-[100] max-w-sm rounded-xl border px-4 py-3 text-sm shadow-lg backdrop-blur ${
        snap.mandatory
          ? "border-amber-400/40 bg-neutral-900/95 text-white"
          : "border-white/10 bg-neutral-900/95 text-white"
      }`}
    >
      <p className="font-semibold">
        {snap.mandatory ? "A required update is available." : snap.chunkError ? "The app needs a refresh." : "A new version is available."}
      </p>
      <p className="mt-1 text-xs text-white/70">
        {snap.warning || busy
          ? `You have ${snap.dirtyCount > 0 ? "unsaved changes" : "a save in progress"}. Save first, or reload anyway to discard.`
          : "Your current work is safe. Update whenever you are ready."}
      </p>
      {snap.latest ? (
        <p className="mt-1 text-[10px] text-white/40">
          {CURRENT_BUILD_ID} → {snap.latest.buildId}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-neutral-900 hover:bg-white/90"
          onClick={() => { void applyUpdate(false); }}
        >
          <RefreshCw size={12} /> Update now
        </button>
        {snap.warning && busy ? (
          <>
            <button
              type="button"
              className="rounded-lg border border-red-400/40 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-500/10"
              onClick={() => { void applyUpdate(true); }}
            >
              Reload anyway
            </button>
            <button
              type="button"
              className="rounded-lg px-2 py-1.5 text-xs text-white/70 hover:text-white"
              onClick={clearUpdateWarning}
            >
              Stay
            </button>
          </>
        ) : (
          <button
            type="button"
            className="rounded-lg px-2 py-1.5 text-xs text-white/70 hover:text-white"
            onClick={postponeUpdate}
          >
            Later
          </button>
        )}
      </div>
    </div>
  );
}
