"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Copy, Loader2, RefreshCw, Send, Trash2, Zap } from "lucide-react";

export function TemplateActions({
  id,
  status,
}: {
  id: string;
  status: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (status !== "PENDING") return;
    const timer = setInterval(async () => {
      try {
        const response = await fetch("/api/templates/" + id);
        if (!response.ok) return;
        const data = (await response.json()) as { template?: { status?: string } };
        if (data.template?.status && data.template.status !== "PENDING") router.refresh();
      } catch {
        // Keep polling; transient network errors are fine.
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [id, status, router]);

  async function submit() {
    setBusy("submit");
    setError("");
    try {
      const response = await fetch("/api/templates/" + id + "/submit", { method: "POST" });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) setError(data.error || "Could not submit.");
      else router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy("");
    }
  }

  async function duplicate() {
    setBusy("duplicate");
    setError("");
    try {
      const response = await fetch("/api/templates/" + id + "/duplicate", { method: "POST" });
      const data = (await response.json()) as { template?: { id: string }; error?: string };
      if (!response.ok || !data.template) setError(data.error || "Could not duplicate.");
      else router.push("/templates/" + data.template.id + "/edit");
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy("");
    }
  }

  async function remove() {
    if (!window.confirm("Delete this draft? This cannot be undone.")) return;
    setBusy("delete");
    setError("");
    try {
      const response = await fetch("/api/templates/" + id, { method: "DELETE" });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) setError(data.error || "Could not delete.");
      else router.push("/templates");
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {status === "DRAFT" ? (
          <>
            <Link href={"/templates/" + id + "/edit"} className="btn btn-ghost">Edit draft</Link>
            <button type="button" onClick={submit} disabled={Boolean(busy)} className="btn btn-primary">
              {busy === "submit" ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              Submit for review
            </button>
            <button type="button" onClick={remove} disabled={Boolean(busy)} aria-label="Delete draft" className="btn btn-danger btn-sm h-10 w-10 px-0">
              <Trash2 size={14} />
            </button>
          </>
        ) : null}
        {status === "APPROVED" ? (
          <Link href="/campaigns/new" className="btn btn-primary"><Zap size={14} /> Use in campaign</Link>
        ) : null}
        {status === "PENDING" ? (
          <button type="button" onClick={() => router.refresh()} className="btn btn-ghost">
            <RefreshCw size={14} /> Refresh status
          </button>
        ) : null}
        {status !== "DRAFT" ? (
          <button type="button" onClick={duplicate} disabled={Boolean(busy)} className="btn btn-ghost">
            {busy === "duplicate" ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />}
            Duplicate
          </button>
        ) : null}
        {status === "REJECTED" ? (
          <button type="button" onClick={duplicate} disabled={Boolean(busy)} className="btn btn-primary">
            <Copy size={14} /> Fix as a copy
          </button>
        ) : null}
      </div>
      {error ? <p className="max-w-md text-right text-[11px] text-rose-600">{error}</p> : null}
    </div>
  );
}
