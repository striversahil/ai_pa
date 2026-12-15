"use client";

import { useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";

export function SyncTemplatesButton() {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  async function sync() {
    setLoading(true);
    setMessage("");
    try {
      const response = await fetch("/api/templates/sync", { method: "POST" });
      const data = (await response.json()) as { synced?: number; matched?: number; error?: string };
      if (!response.ok) {
        setMessage(data.error || "Sync failed");
      } else {
        setMessage("Synced " + (data.synced || 0) + " template" + (data.synced === 1 ? "" : "s") + ".");
        setTimeout(() => window.location.reload(), 700);
      }
    } catch {
      setMessage("Could not reach Meta.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {message ? <span className="hidden text-[10.5px] text-slate-500 sm:inline">{message}</span> : null}
      <button type="button" onClick={sync} disabled={loading} className="btn btn-ghost">
        {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
        Sync status
      </button>
    </div>
  );
}
