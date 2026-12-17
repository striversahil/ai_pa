"use client";

import { useState } from "react";
import { Mail, MessageCircle } from "lucide-react";
import { PageHeader, cn } from "../ui";
import { AudienceManager } from "../audience-manager";
import { EmailAudience } from "../email/email-audience";

type AudienceTab = "whatsapp" | "email";

interface Suppression {
  id: string;
  phone: string;
  reason: string;
  source: string;
  created_at: string;
}

interface Metrics {
  contacts: number;
  suppressed_imports: number;
  failed: number;
  sent: number;
}

export function AudienceWorkspace({
  initialSuppressions,
  metrics,
  defaultCountry,
  initialTab = "whatsapp",
}: {
  initialSuppressions: Suppression[];
  metrics: Metrics;
  defaultCountry: string;
  initialTab?: AudienceTab;
}) {
  const [tab, setTab] = useState<AudienceTab>(initialTab);

  const tabs: Array<{ key: AudienceTab; label: string; icon: typeof MessageCircle; hint: string }> = [
    { key: "whatsapp", label: "WhatsApp & imports", icon: MessageCircle, hint: "Contacts reached, opt-outs and import filters" },
    { key: "email", label: "Email audience", icon: Mail, hint: "Email contacts and suppression list" },
  ];

  return (
    <div className="fade-up">
      <PageHeader
        eyebrow="Leads"
        title="Audience"
        description="One place for every contact and consent record. WhatsApp opt-outs and email suppressions are enforced before any send."
      />

      <div className="mb-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={cn(
              "flex items-start gap-3 rounded-xl border px-4 py-3 text-left transition",
              tab === item.key
                ? "border-[var(--brand)] bg-[var(--brand-soft)]"
                : "border-[var(--line)] bg-white hover:border-slate-300"
            )}
          >
            <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg", tab === item.key ? "bg-[#141412] text-[#d9ff57]" : "bg-slate-100 text-slate-500")}>
              <item.icon size={15} />
            </span>
            <span>
              <span className="block text-[12px] font-semibold text-slate-900">{item.label}</span>
              <span className="mt-0.5 block text-[10.5px] leading-relaxed text-slate-500">{item.hint}</span>
            </span>
          </button>
        ))}
      </div>

      {tab === "whatsapp" ? (
        <AudienceManager
          embedded
          initialSuppressions={initialSuppressions}
          metrics={metrics}
          defaultCountry={defaultCountry}
        />
      ) : (
        <EmailAudience />
      )}
    </div>
  );
}
