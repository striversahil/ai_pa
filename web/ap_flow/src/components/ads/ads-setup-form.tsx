"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  FileText,
  Globe2,
  Loader2,
  Megaphone,
  MessageCircle,
  Plus,
} from "lucide-react";
import type { AdSetupMode, AdSetupResult, PublicTrackingLink } from "@/lib/ads-types";
import { cn } from "../ui";
import { AdsLeadFormPicker } from "./ads-lead-form-picker";

const MODES: Array<{ key: AdSetupMode; title: string; description: string; icon: typeof FileText }> = [
  {
    key: "LEAD_FORM",
    title: "Lead form",
    description: "Meta instant form (Lead Ads). New leads arrive by webhook and land in the inbox.",
    icon: FileText,
  },
  {
    key: "WHATSAPP",
    title: "Click to WhatsApp",
    description: "Ad opens a WhatsApp chat. Referral click IDs are captured for CTWA attribution.",
    icon: MessageCircle,
  },
  {
    key: "LANDING",
    title: "Landing page",
    description: "Send clicks to your website through a tracked /t link with UTM forwarding.",
    icon: Globe2,
  },
];

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="label">{label}</span>
      {children}
      {hint ? <p className="hint mt-1">{hint}</p> : null}
    </div>
  );
}

export function AdsSetupForm({
  configured,
  links,
  onCreated,
}: {
  configured: boolean;
  links: PublicTrackingLink[];
  onCreated: () => void;
}) {
  const [mode, setMode] = useState<AdSetupMode>("LEAD_FORM");
  const [campaignName, setCampaignName] = useState("");
  const [adSetName, setAdSetName] = useState("");
  const [adName, setAdName] = useState("");
  const [dailyBudget, setDailyBudget] = useState("500");
  const [countries, setCountries] = useState("IN");
  const [ageMin, setAgeMin] = useState("18");
  const [ageMax, setAgeMax] = useState("65");
  const [gender, setGender] = useState<"ALL" | "MEN" | "WOMEN">("ALL");
  const [leadFormId, setLeadFormId] = useState("");
  const [message, setMessage] = useState("");
  const [headline, setHeadline] = useState("");
  const [description, setDescription] = useState("");
  const [imageHash, setImageHash] = useState("");
  const [destinationUrl, setDestinationUrl] = useState("");
  const [trackingLinkId, setTrackingLinkId] = useState("");
  const [whatsappPhone, setWhatsappPhone] = useState("");
  const [activateNow, setActivateNow] = useState(false);
  const [scheduleActivate, setScheduleActivate] = useState(false);
  const [activateAt, setActivateAt] = useState(() => {
    const date = new Date(Date.now() + 60 * 60 * 1000);
    const pad = (value: number) => String(value).padStart(2, "0");
    return (
      date.getFullYear() +
      "-" +
      pad(date.getMonth() + 1) +
      "-" +
      pad(date.getDate()) +
      "T" +
      pad(date.getHours()) +
      ":" +
      pad(date.getMinutes())
    );
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<AdSetupResult | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    setNotice("");
    setResult(null);
    let activateIso = "";
    if (scheduleActivate) {
      const target = new Date(activateAt);
      if (!activateAt || Number.isNaN(target.getTime())) {
        setError("Choose a valid activation date and time.");
        setSubmitting(false);
        return;
      }
      if (target.getTime() <= Date.now()) {
        setError("Activation time must be in the future.");
        setSubmitting(false);
        return;
      }
      activateIso = target.toISOString();
    }
    try {
      const response = await fetch("/api/ads/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          campaignName,
          adSetName,
          adName,
          dailyBudget: Number(dailyBudget),
          countries: countries.split(/[,\s]+/).filter(Boolean),
          ageMin: Number(ageMin),
          ageMax: Number(ageMax),
          gender,
          leadFormId,
          message,
          headline,
          description,
          imageHash,
          destinationUrl,
          trackingLinkId,
          whatsappPhone,
          status: scheduleActivate ? "PAUSED" : activateNow ? "ACTIVE" : "PAUSED",
          ...(scheduleActivate ? { activateAt: activateIso } : {}),
        }),
      });
      const data = (await response.json()) as {
        result?: AdSetupResult;
        schedule?: { next_run_at?: string };
        error?: string;
      };
      if (!response.ok || !data.result) {
        setError(data.error || "Could not create the Meta Ads campaign.");
        return;
      }
      setResult(data.result);
      setNotice(
        "Created in Meta as PAUSED" +
          (scheduleActivate && data.schedule?.next_run_at
            ? " and scheduled to activate at " + new Date(data.schedule.next_run_at).toLocaleString()
            : activateNow
              ? " and active"
              : "") +
          ". Campaign " +
          data.result.campaignId +
          " · Ad " +
          data.result.adId +
          "."
      );
      onCreated();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <section className="app-card overflow-hidden">
          <div className="border-b border-[var(--line)] px-5 py-4">
            <h2 className="text-[13px] font-semibold text-slate-900">1. Choose where the ad sends people</h2>
            <p className="mt-0.5 text-[10.5px] text-slate-400">
              Creates a campaign, ad set, creative and ad through the Meta Marketing API in one flow.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2.5 px-5 py-4 sm:grid-cols-3">
            {MODES.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setMode(item.key)}
                className={cn(
                  "rounded-xl border p-3 text-left transition",
                  mode === item.key
                    ? "border-[#141412] bg-[#141412] text-white shadow-sm"
                    : "border-[var(--line)] bg-white text-slate-600 hover:border-slate-300"
                )}
              >
                <span className={cn("mb-2 grid h-8 w-8 place-items-center rounded-lg", mode === item.key ? "bg-[#d9ff57] text-[#141412]" : "bg-slate-100 text-slate-500")}>
                  <item.icon size={15} />
                </span>
                <span className="block text-[12px] font-semibold">{item.title}</span>
                <span className={cn("mt-1 block text-[10px] leading-relaxed", mode === item.key ? "text-slate-300" : "text-slate-400")}>
                  {item.description}
                </span>
              </button>
            ))}
          </div>
          <div className="border-t border-[var(--line)] px-5 py-4">
            {mode === "LEAD_FORM" ? (
              <AdsLeadFormPicker configured={configured} value={leadFormId} onChange={setLeadFormId} />
            ) : null}
            {mode === "WHATSAPP" ? (
              <Field label="WhatsApp number (digits with country code)" hint="Used for the WhatsApp destination and click-to-chat link.">
                <input
                  value={whatsappPhone}
                  onChange={(event) => setWhatsappPhone(event.target.value)}
                  placeholder="919876543210"
                  className="input mono max-w-sm"
                />
              </Field>
            ) : null}
            {mode === "LANDING" ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Destination URL" hint="Required when no existing tracking link is selected.">
                  <input
                    value={destinationUrl}
                    onChange={(event) => setDestinationUrl(event.target.value)}
                    placeholder="https://example.com/landing"
                    className="input"
                  />
                </Field>
                <Field label="Tracking link (optional)" hint="Choose an existing /t link or leave blank to auto-create one.">
                  <select value={trackingLinkId} onChange={(event) => setTrackingLinkId(event.target.value)} className="select">
                    <option value="">Auto-create from destination URL</option>
                    {links.map((link) => (
                      <option key={link.id} value={link.id}>
                        {link.name} (/t/{link.slug})
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            ) : null}
          </div>
        </section>

        <section className="app-card overflow-hidden">
          <div className="border-b border-[var(--line)] px-5 py-4">
            <h2 className="text-[13px] font-semibold text-slate-900">2. Campaign, ad set and creative</h2>
          </div>
          <div className="grid grid-cols-1 gap-3.5 px-5 py-4 sm:grid-cols-2">
            <Field label="Campaign name">
              <input value={campaignName} onChange={(event) => setCampaignName(event.target.value)} placeholder="Q1 B2B enquiries" className="input" />
            </Field>
            <Field label="Daily budget (account currency)" hint="Converted to minor units for Meta.">
              <input type="number" min={1} step="0.01" value={dailyBudget} onChange={(event) => setDailyBudget(event.target.value)} className="input" />
            </Field>
            <Field label="Ad set name (optional)" hint="Defaults to the campaign name + Ad set.">
              <input value={adSetName} onChange={(event) => setAdSetName(event.target.value)} className="input" />
            </Field>
            <Field label="Ad name (optional)" hint="Defaults to the campaign name + Ad.">
              <input value={adName} onChange={(event) => setAdName(event.target.value)} className="input" />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Primary text" hint="Main copy shown above the creative.">
                <textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={3} placeholder="Tell buyers what you offer and the next step." className="input h-auto py-2" />
              </Field>
            </div>
            <Field label="Headline">
              <input value={headline} onChange={(event) => setHeadline(event.target.value)} className="input" />
            </Field>
            <Field label="Description">
              <input value={description} onChange={(event) => setDescription(event.target.value)} className="input" />
            </Field>
            <Field label="Image hash (optional)" hint="Upload the image to Meta first if you have its image_hash; text-only creative works too.">
              <input value={imageHash} onChange={(event) => setImageHash(event.target.value)} className="input mono" />
            </Field>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Countries">
                <input value={countries} onChange={(event) => setCountries(event.target.value)} placeholder="IN" className="input mono" />
              </Field>
              <Field label="Age min">
                <input type="number" min={18} max={65} value={ageMin} onChange={(event) => setAgeMin(event.target.value)} className="input" />
              </Field>
              <Field label="Age max">
                <input type="number" min={18} max={65} value={ageMax} onChange={(event) => setAgeMax(event.target.value)} className="input" />
              </Field>
            </div>
            <Field label="Gender">
              <select value={gender} onChange={(event) => setGender(event.target.value as "ALL" | "MEN" | "WOMEN")} className="select">
                <option value="ALL">All</option>
                <option value="MEN">Men</option>
                <option value="WOMEN">Women</option>
              </select>
            </Field>
          </div>
        </section>
      </div>

      <aside className="space-y-4">
        <section className="app-card overflow-hidden">
          <div className="border-b border-[var(--line)] px-4 py-3.5">
            <div className="flex items-center gap-2">
              <Megaphone size={13} className="text-slate-400" />
              <h2 className="text-[12px] font-semibold text-slate-900">3. Review &amp; launch</h2>
            </div>
          </div>
          <div className="space-y-3 px-4 py-4">
            {!configured ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[10.5px] leading-relaxed text-amber-800">
                Connect your ad account and Page in Settings before creating campaigns.
              </p>
            ) : null}
            <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--line)] bg-[#fafaf7] px-3 py-2.5">
              <input
                type="checkbox"
                checked={activateNow && !scheduleActivate}
                onChange={(event) => {
                  setActivateNow(event.target.checked);
                  if (event.target.checked) setScheduleActivate(false);
                }}
                className="mt-0.5 h-3.5 w-3.5 accent-[#141412]"
              />
              <span>
                <span className="block text-[11px] font-semibold text-slate-700">Activate immediately</span>
                <span className="mt-0.5 block text-[10px] leading-relaxed text-slate-400">
                  Leave off to create the campaign, ad set and ad paused so you can review them in Meta first.
                </span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--line)] bg-[#fafaf7] px-3 py-2.5">
              <input
                type="checkbox"
                checked={scheduleActivate}
                onChange={(event) => {
                  setScheduleActivate(event.target.checked);
                  if (event.target.checked) setActivateNow(false);
                }}
                className="mt-0.5 h-3.5 w-3.5 accent-[#141412]"
              />
              <span>
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                  <CalendarClock size={12} /> Schedule activation
                </span>
                <span className="mt-0.5 block text-[10px] leading-relaxed text-slate-400">
                  Create paused now and activate the campaign, ad set and ad automatically at the chosen time.
                </span>
              </span>
            </label>
            {scheduleActivate ? (
              <label className="block">
                <span className="label">Activation date and time (your timezone)</span>
                <input
                  type="datetime-local"
                  className="input"
                  value={activateAt}
                  onChange={(event) => setActivateAt(event.target.value)}
                />
              </label>
            ) : null}

            {error ? (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[10.5px] text-rose-700">
                <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}
            {notice ? (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[10.5px] text-emerald-800">
                <CheckCircle2 size={12} className="mt-0.5 shrink-0" />
                <span>{notice}</span>
              </div>
            ) : null}
            {result ? (
              <div className="space-y-1 rounded-xl border border-[var(--line)] bg-white px-3 py-2.5 text-[10px] text-slate-500">
                <p>Campaign <span className="mono text-slate-700">{result.campaignId}</span></p>
                <p>Ad set <span className="mono text-slate-700">{result.adSetId}</span></p>
                <p>Ad <span className="mono text-slate-700">{result.adId}</span></p>
                {result.trackingUrl ? (
                  <a href={result.trackingUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline">
                    Open tracking link <ExternalLink size={10} />
                  </a>
                ) : null}
              </div>
            ) : null}

            <button type="submit" disabled={submitting || !configured} className="btn btn-primary w-full justify-center">
              {submitting ? <Loader2 size={14} className="animate-spin" /> : <Megaphone size={14} />}
              {submitting ? "Creating in Meta..." : scheduleActivate ? "Create & schedule activation" : activateNow ? "Create & activate campaign" : "Create paused campaign"}
            </button>
            <p className="text-[10px] leading-relaxed text-slate-400">
              Meta creates the hierarchy with the chosen destination: Lead Ads optimization for forms, Conversations for
              click-to-WhatsApp, or link clicks for landing pages.
            </p>
          </div>
        </section>
      </aside>
    </form>
  );
}
