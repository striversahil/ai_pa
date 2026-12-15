import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Clock3,
  ExternalLink,
  FileText,
  ImageIcon,
  Info,
  Layers,
  MessageSquare,
  Phone,
  ShieldAlert,
  Sparkles,
  Type,
  XCircle,
} from "lucide-react";
import { getTemplate, getTemplateEvents } from "@/lib/templates";
import { q } from "@/lib/db";
import { formatDate, relativeTime } from "@/lib/format";
import { CategoryBadge, StatusBadge } from "@/components/status";
import { PageHeader, cn } from "@/components/ui";
import { TemplatePreview } from "@/components/template-preview";
import { TemplateActions } from "@/components/template-actions";
import { TemplateTest } from "@/components/template-test";

export default async function TemplateDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const template = await getTemplate(id);
  if (!template) notFound();
  const [events, usage] = await Promise.all([
    getTemplateEvents(id),
    q<{ count: number; recent: string | null }>(
      "SELECT count(*)::int AS count, max(name) AS recent FROM campaigns WHERE template_id = $1",
      [id]
    ),
  ]);
  const campaignCount = usage.rows[0]?.count || 0;

  const statusMeta =
    template.status === "APPROVED"
      ? { icon: CheckCircle2, tone: "text-emerald-600 bg-emerald-50 border-emerald-200", title: "Approved by Meta", text: "This template is ready to use in a campaign. Content and sample values passed review." }
      : template.status === "PENDING"
        ? { icon: Clock3, tone: "text-amber-600 bg-amber-50 border-amber-200", title: "In review with Meta", text: "Meta normally reviews templates in 5–30 minutes. This page refreshes automatically." }
        : template.status === "REJECTED"
          ? { icon: XCircle, tone: "text-rose-600 bg-rose-50 border-rose-200", title: "Rejected by Meta", text: "Fix the flagged content by duplicating this template into a new draft." }
          : template.status === "DRAFT"
            ? { icon: FileText, tone: "text-slate-600 bg-slate-50 border-slate-200", title: "Draft — not submitted", text: "Submit the template when the content and samples are ready for Meta review." }
            : { icon: ShieldAlert, tone: "text-amber-600 bg-amber-50 border-amber-200", title: template.status, text: "This template cannot be used until Meta restores it." };
  const StatusIcon = statusMeta.icon;
  const headerIcon = template.header_type === "IMAGE" ? ImageIcon : template.header_type === "TEXT" ? Type : FileText;
  const HeaderIcon = headerIcon;

  const bodyParts = template.body_text.split(/(\{\{\s*[a-zA-Z0-9_]+\s*\}\})/g);

  return (
    <div className="fade-up">
      <Link href="/templates" className="mb-5 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-slate-500 hover:text-slate-800">
        <ArrowLeft size={13} /> Templates
      </Link>

      <PageHeader
        eyebrow="Template detail"
        title={template.name}
        description={"Created " + relativeTime(template.created_at) + " · " + template.language}
        actions={<TemplateActions id={template.id} status={template.status} />}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <StatusBadge status={template.status} />
        <CategoryBadge category={template.category} />
        <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">
          <HeaderIcon size={10} /> {template.header_type.toLowerCase()} header
        </span>
        {template.quality ? (
          <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">
            <Sparkles size={10} /> Quality {template.quality.toLowerCase()}
          </span>
        ) : null}
      </div>

      <div className={cn("mb-4 flex items-start gap-2.5 rounded-xl border px-4 py-3", statusMeta.tone)}>
        <StatusIcon size={16} className="mt-0.5 shrink-0" />
        <div>
          <p className="text-[12px] font-semibold">{statusMeta.title}</p>
          <p className="mt-0.5 text-[11px] leading-relaxed opacity-80">{statusMeta.text}</p>
          {template.rejection_reason ? (
            <p className="mt-1.5 inline-flex rounded-md bg-white/70 px-2 py-0.5 text-[10.5px] font-medium">
              Reason: {template.rejection_reason.replace(/_/g, " ").toLowerCase()}
            </p>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_370px]">
        <div className="space-y-4">
          <section className="app-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
              <div>
                <h2 className="text-[13.5px] font-semibold text-slate-900">Rendered message</h2>
                <p className="mt-0.5 text-[10.5px] text-slate-400">Preview uses your submitted sample values</p>
              </div>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[9.5px] font-medium text-emerald-700">Recipient view</span>
            </div>
            <div className="grid grid-cols-1 gap-5 p-5 md:grid-cols-[320px_1fr]">
              <div className="flex justify-center">
                <TemplatePreview template={template} />
              </div>
              <div className="min-w-0 space-y-4">
                <div>
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">Body content</p>
                  <p className="whitespace-pre-line text-[12.5px] leading-relaxed text-slate-700">
                    {bodyParts.map((part, index) =>
                      /^\{\{/.test(part) ? (
                        <span key={index} className="mx-0.5 rounded bg-emerald-50 px-1 py-0.5 font-medium text-emerald-700">{part}</span>
                      ) : (
                        <span key={index}>{part}</span>
                      )
                    )}
                  </p>
                </div>
                {template.footer_text ? (
                  <div>
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">Footer</p>
                    <p className="text-[12px] text-slate-500">{template.footer_text}</p>
                  </div>
                ) : null}
                <div>
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">Sample values</p>
                  {Object.keys(template.samples || {}).length === 0 ? (
                    <p className="text-[11.5px] text-slate-400">No variables in this template.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {Object.entries(template.samples).map(([key, value]) => (
                        <div key={key} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2">
                          <span className="mono text-[10.5px] text-emerald-700">{"{{" + key + "}}"}</span>
                          <span className="truncate text-[11.5px] text-slate-600">{value}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {template.header_type !== "NONE" ? (
                  <div>
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">Header</p>
                    {template.header_type === "TEXT" ? (
                      <p className="text-[12px] font-medium text-slate-700">{template.header_text}</p>
                    ) : template.header_media_url ? (
                      <div className="space-y-1.5">
                        {template.header_type === "IMAGE" ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={template.header_media_url}
                            alt="Template header sample"
                            className="h-24 w-full max-w-[240px] rounded-lg border border-slate-200 object-cover"
                          />
                        ) : null}
                        <a href={template.header_media_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 hover:underline">
                          View attached sample <ExternalLink size={10} className="shrink-0" />
                        </a>
                      </div>
                    ) : (
                      <p className="text-[11.5px] text-slate-400">No media attached</p>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          </section>

          <section className="app-card overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-3.5">
              <h2 className="text-[13.5px] font-semibold text-slate-900">Buttons</h2>
            </div>
            {template.buttons.length === 0 ? (
              <p className="px-5 py-6 text-[11.5px] text-slate-400">No buttons on this template.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {template.buttons.map((button, index) => (
                  <div key={index} className="flex items-center gap-3 px-5 py-3">
                    <span className="grid h-7 w-7 place-items-center rounded-md bg-slate-100 text-slate-500">
                      {button.type === "URL" ? <ExternalLink size={13} /> : button.type === "PHONE_NUMBER" ? <Phone size={13} /> : <MessageSquare size={13} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-medium text-slate-800">{button.text}</p>
                      <p className="mt-0.5 text-[10px] text-slate-400">
                        {button.type === "URL" ? button.url : button.type === "PHONE_NUMBER" ? button.phone_number : button.type === "COPY_CODE" ? "Copy code: " + (button.example || "") : "Quick reply"}
                      </p>
                    </div>
                    <span className="rounded bg-slate-50 px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-slate-400">{button.type.replace("_", " ")}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <aside className="space-y-4">
          <TemplateTest template={template} />

          <section className="app-card overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3.5">
              <h2 className="text-[12.5px] font-semibold text-slate-900">Review timeline</h2>
            </div>
            <div className="px-4 py-4">
              {events.length === 0 ? (
                <p className="text-[11px] text-slate-400">No events yet.</p>
              ) : (
                <ol className="relative space-y-4 border-l border-slate-200 pl-4">
                  {events.map((event, index) => (
                    <li key={event.id} className="relative">
                      <span className={cn("absolute -left-[21px] top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white", index === 0 ? "bg-emerald-500" : "bg-slate-300")} />
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-semibold text-slate-700">{event.status.replace(/_/g, " ")}</p>
                        <span className="text-[9px] text-slate-400">{relativeTime(event.created_at)}</span>
                      </div>
                      {event.note ? <p className="mt-0.5 text-[10.5px] leading-relaxed text-slate-400">{event.note}</p> : null}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>

          <section className="app-card overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3.5">
              <h2 className="text-[12.5px] font-semibold text-slate-900">Meta record</h2>
            </div>
            <dl className="divide-y divide-slate-100 text-[11px]">
              {[
                ["Meta ID", template.meta_id || "Not submitted"],
                ["Language", template.language],
                ["Category", template.category],
                ["Quality", template.quality || "—"],
                ["Submitted", template.submitted_at ? formatDate(template.submitted_at) : "—"],
                ["Created", formatDate(template.created_at)],
              ].map(([label, value]) => (
                <div key={label} className="flex items-start justify-between gap-3 px-4 py-2.5">
                  <dt className="text-slate-400">{label}</dt>
                  <dd className={cn("max-w-[190px] text-right font-medium text-slate-700", label === "Meta ID" && "mono break-all text-[10px]")}>{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="app-card overflow-hidden">
            <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3.5">
              <Layers size={13} className="text-slate-400" />
              <h2 className="text-[12.5px] font-semibold text-slate-900">Campaign usage</h2>
            </div>
            <div className="px-4 py-4">
              <p className="text-[24px] font-semibold text-slate-900">{campaignCount}</p>
              <p className="mt-0.5 text-[10.5px] text-slate-400">campaign{campaignCount === 1 ? "" : "s"} built with this template</p>
              {campaignCount > 0 ? (
                <Link href="/campaigns" className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">View campaigns <ArrowLeft size={11} className="rotate-180" /></Link>
              ) : null}
            </div>
          </section>

          {template.status === "REJECTED" ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3.5">
              <div className="flex items-start gap-2">
                <Info size={14} className="mt-0.5 shrink-0 text-rose-600" />
                <div>
                  <p className="text-[11px] font-semibold text-rose-900">How to get approved next time</p>
                  <ul className="mt-1.5 space-y-1 text-[10.5px] leading-relaxed text-rose-800">
                    <li>• Match the category to the actual intent</li>
                    <li>• Remove promotional wording from utility messages</li>
                    <li>• Use realistic sample values, not placeholders</li>
                    <li>• Keep opt-out language clear on marketing</li>
                  </ul>
                </div>
              </div>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
