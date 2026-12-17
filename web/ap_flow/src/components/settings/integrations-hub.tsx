import Link from "next/link";
import {
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Mail,
  Megaphone,
  Store,
  Webhook,
} from "lucide-react";
import type { PublicSettings } from "@/lib/types";
import { cn } from "../ui";

interface IntegrationCard {
  href: string;
  title: string;
  description: string;
  icon: typeof Webhook;
  tone: string;
  configured: boolean;
  status: string;
}

export function IntegrationsHub({ settings }: { settings: PublicSettings }) {
  const whatsapp = Boolean(settings.meta.wabaId && settings.meta.hasToken);
  const metaAds = Boolean(settings.metaAds.adAccountId && settings.metaAds.hasToken);
  const email = Boolean(settings.email.fromEmail && settings.email.domain);

  const cards: IntegrationCard[] = [
    {
      href: "/settings/integrations/whatsapp",
      title: "WhatsApp Cloud API",
      description: "WABA, phone number, token, webhook and send rate.",
      icon: Webhook,
      tone: "bg-emerald-50 text-emerald-600",
      configured: whatsapp,
      status: whatsapp ? "Connected" : "Not connected",
    },
    {
      href: "/settings/integrations/meta-ads",
      title: "Meta Ads",
      description: "Ad account, Facebook Page, pixel and optional token.",
      icon: Megaphone,
      tone: "bg-sky-50 text-sky-600",
      configured: metaAds,
      status: metaAds ? "Configured" : "Not configured",
    },
    {
      href: "/settings/integrations/email",
      title: "Email sending",
      description: "Sender identity, sending domain, warmup and limits.",
      icon: Mail,
      tone: "bg-violet-50 text-violet-600",
      configured: email,
      status: email ? "Configured" : "Not configured",
    },
    {
      href: "/settings/integrations/marketplaces",
      title: "Marketplaces",
      description: "IndiaMART, TradeIndia, JustDial, Alibaba and bridges.",
      icon: Store,
      tone: "bg-amber-50 text-amber-600",
      configured: false,
      status: "Manage",
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map((card) => (
        <Link
          key={card.href}
          href={card.href}
          className="app-card group flex flex-col px-4 py-4 transition hover:-translate-y-0.5"
        >
          <div className="flex items-start justify-between gap-2">
            <span className={cn("grid h-9 w-9 place-items-center rounded-xl", card.tone)}>
              <card.icon size={16} />
            </span>
            <ArrowUpRight size={14} className="text-slate-300 transition group-hover:text-slate-500" />
          </div>
          <h3 className="mt-3 text-[12.5px] font-semibold text-slate-900">{card.title}</h3>
          <p className="mt-1 flex-1 text-[10.5px] leading-relaxed text-slate-500">{card.description}</p>
          <span
            className={cn(
              "mt-3 inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-0.5 text-[9.5px] font-semibold ring-1 ring-inset",
              card.configured
                ? "bg-emerald-50 text-emerald-700 ring-emerald-200/70"
                : "bg-slate-100 text-slate-500 ring-slate-200"
            )}
          >
            {card.configured ? (
              <CheckCircle2 size={10} />
            ) : card.href.includes("marketplaces") ? (
              <Store size={10} />
            ) : (
              <Ban size={10} />
            )}
            {card.status}
          </span>
        </Link>
      ))}
    </div>
  );
}
