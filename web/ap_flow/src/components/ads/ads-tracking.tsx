"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  Loader2,
  MousePointerClick,
  Plus,
  Trash2,
} from "lucide-react";
import type { PublicTrackingLink, TrackingEventRecord } from "@/lib/ads-types";
import { formatDate, formatNumber, relativeTime } from "@/lib/format";
import { cn, EmptyState } from "../ui";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="label">{label}</span>
      {children}
      {hint ? <p className="hint mt-1">{hint}</p> : null}
    </div>
  );
}

export function AdsTracking({
  links,
  events,
  onChanged,
}: {
  links: PublicTrackingLink[];
  events: TrackingEventRecord[];
  onChanged: () => void;
}) {
  const [origin, setOrigin] = useState("");
  const [name, setName] = useState("");
  const [destinationUrl, setDestinationUrl] = useState("");
  const [utmSource, setUtmSource] = useState("meta");
  const [utmMedium, setUtmMedium] = useState("paid");
  const [utmCampaign, setUtmCampaign] = useState("");
  const [utmContent, setUtmContent] = useState("");
  const [utmTerm, setUtmTerm] = useState("");
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [copied, setCopied] = useState("");
  const [selectedId, setSelectedId] = useState(links[0]?.id || "");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (!selectedId && links[0]) setSelectedId(links[0].id);
  }, [links, selectedId]);

  async function copy(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied(""), 1600);
    } catch {
      setError("Clipboard access was blocked by the browser.");
    }
  }

  async function createLink(event: React.FormEvent) {
    event.preventDefault();
    setCreating(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/ads/tracking-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          destinationUrl,
          utmSource,
          utmMedium,
          utmCampaign,
          utmContent,
          utmTerm,
        }),
      });
      const data = (await response.json()) as { link?: PublicTrackingLink; error?: string };
      if (!response.ok || !data.link) {
        setError(data.error || "Could not create the tracking link.");
        return;
      }
      setName("");
      setDestinationUrl("");
      setUtmCampaign("");
      setUtmContent("");
      setUtmTerm("");
      setSelectedId(data.link.id);
      setNotice("Tracking link created: " + data.link.url);
      onChanged();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setCreating(false);
    }
  }

  async function patchLink(id: string, body: Record<string, unknown>) {
    setBusyId(id);
    setError("");
    try {
      const response = await fetch("/api/ads/tracking-links/" + id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error || "Could not update the tracking link.");
        return;
      }
      onChanged();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusyId("");
    }
  }

  async function removeLink(link: PublicTrackingLink) {
    if (!window.confirm("Delete tracking link \"" + link.name + "\"? The /t/" + link.slug + " URL will stop working.")) return;
    setBusyId(link.id);
    setError("");
    try {
      const response = await fetch("/api/ads/tracking-links/" + link.id, { method: "DELETE" });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error || "Could not delete the tracking link.");
        return;
      }
      if (selectedId === link.id) setSelectedId("");
      setNotice("Tracking link deleted.");
      onChanged();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusyId("");
    }
  }

  const selected = links.find((link) => link.id === selectedId) || links[0] || null;
  const base = origin || "";
  const scriptSnippet = selected
    ? '<script async src="' + base + "/api/track/script?slug=" + selected.slug + '"></script>'
    : "";
  const pixelSnippet = selected
    ? '<img src="' + base + "/api/track/pixel?slug=" + selected.slug + '" width="1" height="1" alt="" />'
    : "";

  return (
    <div className="space-y-4">
      {error ? (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[11px] text-rose-700">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" /> <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss error">×</button>
        </div>
      ) : null}
      {notice ? (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[11px] text-emerald-800">
          <CheckCircle2 size={13} className="mt-0.5 shrink-0" /> <span className="flex-1 break-all">{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss notice">×</button>
        </div>
      ) : null}

      <form onSubmit={createLink} className="app-card overflow-hidden">
        <div className="border-b border-[var(--line)] px-5 py-4">
          <h2 className="text-[13px] font-semibold text-slate-900">Create a tracking link</h2>
          <p className="mt-0.5 text-[10.5px] text-slate-400">
            First-party /t link: records the click, forwards UTM parameters and appends a session id your landing form
            tracker can use.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Name">
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Diwali landing" className="input" />
          </Field>
          <Field label="Destination URL">
            <input value={destinationUrl} onChange={(event) => setDestinationUrl(event.target.value)} placeholder="https://example.com/offer" className="input" />
          </Field>
          <Field label="UTM source">
            <input value={utmSource} onChange={(event) => setUtmSource(event.target.value)} className="input mono" />
          </Field>
          <Field label="UTM medium">
            <input value={utmMedium} onChange={(event) => setUtmMedium(event.target.value)} className="input mono" />
          </Field>
          <Field label="UTM campaign">
            <input value={utmCampaign} onChange={(event) => setUtmCampaign(event.target.value)} className="input mono" />
          </Field>
          <Field label="UTM content">
            <input value={utmContent} onChange={(event) => setUtmContent(event.target.value)} className="input mono" />
          </Field>
          <Field label="UTM term">
            <input value={utmTerm} onChange={(event) => setUtmTerm(event.target.value)} className="input mono" />
          </Field>
          <div className="flex items-end">
            <button type="submit" disabled={creating} className="btn btn-primary w-full justify-center">
              {creating ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Create link
            </button>
          </div>
        </div>
      </form>

      {links.length === 0 ? (
        <EmptyState
          icon={MousePointerClick}
          title="No tracking links yet"
          description="Create one above and use it as the destination for landing-page ads or any offline campaign. Clicks, page views and lead submissions appear here."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_400px]">
          <div className="space-y-2.5">
            {links.map((link) => (
              <article
                key={link.id}
                className={cn(
                  "app-card px-4 py-3.5 transition",
                  selected?.id === link.id && "ring-2 ring-[#141412]/15"
                )}
              >
                <div className="flex flex-wrap items-start gap-2">
                  <button type="button" onClick={() => setSelectedId(link.id)} className="min-w-0 flex-1 text-left">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[12.5px] font-semibold text-slate-800">{link.name}</h3>
                      <span className={cn("rounded-full px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-wide", link.enabled ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500")}>
                        {link.enabled ? "Enabled" : "Disabled"}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-wide text-slate-500">/t/{link.slug}</span>
                    </div>
                    <p className="mt-1 truncate text-[10.5px] text-slate-400">{link.destination_url}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-500">
                      <span className="inline-flex items-center gap-1"><MousePointerClick size={10} /> {formatNumber(link.clicks)} clicks</span>
                      <span className="inline-flex items-center gap-1"><Eye size={10} /> {formatNumber(link.leads)} leads</span>
                      <span className="mono text-slate-400">{link.utm_source} / {link.utm_medium}</span>
                      {link.utm_campaign ? <span className="mono text-slate-400">{link.utm_campaign}</span> : null}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => copy(link.url, link.id)}
                    className="btn btn-ghost btn-sm shrink-0"
                    title="Copy tracking URL"
                  >
                    {copied === link.id ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />} {copied === link.id ? "Copied" : "Copy URL"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void patchLink(link.id, { enabled: !link.enabled })}
                    disabled={busyId === link.id}
                    className="btn btn-ghost btn-sm shrink-0"
                  >
                    {busyId === link.id ? <Loader2 size={11} className="animate-spin" /> : null}
                    {link.enabled ? "Disable" : "Enable"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeLink(link)}
                    disabled={busyId === link.id}
                    aria-label={"Delete " + link.name}
                    className="btn btn-ghost btn-sm shrink-0 px-2 text-rose-500"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
                <p className="mono mt-2 truncate rounded-lg border border-[var(--line)] bg-[#fafaf7] px-2.5 py-1.5 text-[9.5px] text-slate-500">
                  {link.url}
                </p>
              </article>
            ))}
          </div>

          <aside className="space-y-4">
            <section className="app-card overflow-hidden">
              <div className="border-b border-[var(--line)] px-4 py-3.5">
                <h2 className="text-[12px] font-semibold text-slate-900">Landing page tracker</h2>
                <p className="mt-0.5 text-[10px] text-slate-400">
                  {selected ? "For \"" + selected.name + "\". Paste before </body> or use the pixel anywhere." : "Create or select a link to see its snippet."}
                </p>
              </div>
              {selected ? (
                <div className="space-y-3 px-4 py-4">
                  <div>
                    <p className="mb-1 text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Script (page views + form leads + WhatsApp clicks)</p>
                    <div className="relative">
                      <code className="mono block max-h-24 overflow-auto break-all rounded-lg border border-[var(--line)] bg-[#fafaf7] px-2.5 py-2 pr-9 text-[9.5px] leading-relaxed text-slate-600">
                        {scriptSnippet}
                      </code>
                      <button
                        type="button"
                        onClick={() => copy(scriptSnippet, "script")}
                        aria-label="Copy script snippet"
                        className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded text-slate-400 hover:bg-white hover:text-slate-700"
                      >
                        {copied === "script" ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <p className="mb-1 text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Pixel (page view only)</p>
                    <div className="relative">
                      <code className="mono block break-all rounded-lg border border-[var(--line)] bg-[#fafaf7] px-2.5 py-2 pr-9 text-[9.5px] leading-relaxed text-slate-600">
                        {pixelSnippet}
                      </code>
                      <button
                        type="button"
                        onClick={() => copy(pixelSnippet, "pixel")}
                        aria-label="Copy pixel snippet"
                        className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded text-slate-400 hover:bg-white hover:text-slate-700"
                      >
                        {copied === "pixel" ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                      </button>
                    </div>
                  </div>
                  <p className="text-[10px] leading-relaxed text-slate-400">
                    The script reads <span className="mono">utm_*</span>, <span className="mono">fbclid</span> and the{" "}
                    <span className="mono">apf_sid</span> parameter appended by <span className="mono">/t/{selected.slug}</span>.
                    Form submissions create an instant lead in the Global Inbox under Meta Ads.
                  </p>
                </div>
              ) : (
                <p className="px-4 py-6 text-center text-[11px] text-slate-400">No tracking link selected.</p>
              )}
            </section>

            <section className="app-card overflow-hidden">
              <div className="border-b border-[var(--line)] px-4 py-3.5">
                <h2 className="text-[12px] font-semibold text-slate-900">Recent tracking events</h2>
              </div>
              {events.length === 0 ? (
                <p className="px-4 py-6 text-center text-[11px] text-slate-400">No events recorded yet.</p>
              ) : (
                <ul className="divide-y divide-[var(--line)]">
                  {events.slice(0, 12).map((event) => (
                    <li key={event.id} className="flex items-center gap-2 px-4 py-2.5">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-wide text-slate-500">
                        {event.event_type.replace(/_/g, " ")}
                      </span>
                      <span className="mono min-w-0 flex-1 truncate text-[9.5px] text-slate-400">
                        {event.slug || event.landing_url || event.destination_url || "—"}
                      </span>
                      <span className="shrink-0 text-[9.5px] text-slate-400" title={formatDate(event.created_at)}>
                        {relativeTime(event.created_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
