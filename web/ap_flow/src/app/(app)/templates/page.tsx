import Link from "next/link";
import { LayoutTemplate, Plus } from "lucide-react";
import { getTemplateCounts, listTemplates } from "@/lib/templates";
import { getPublicSettings } from "@/lib/settings";
import { PageHeader, EmptyState, cn } from "@/components/ui";
import { TemplateCard } from "@/components/template-card";
import { SyncTemplatesButton } from "@/components/sync-templates-button";

const TABS = ["ALL", "APPROVED", "PENDING", "DRAFT", "REJECTED"];

export default async function TemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const params = await searchParams;
  const status = (params.status || "ALL").toUpperCase();
  const [templates, counts, settings] = await Promise.all([
    listTemplates(TABS.includes(status) ? status : "ALL"),
    getTemplateCounts(),
    getPublicSettings(),
  ]);

  return (
    <div className="fade-up">
      <PageHeader
        eyebrow="Message library"
        title="Templates"
        description="Build reusable, Meta-approved messages. Template content is reviewed automatically before it can be sent."
        actions={
          <>
            {settings.meta.wabaId && settings.meta.hasToken ? <SyncTemplatesButton /> : null}
            <Link href="/templates/new" className="btn btn-primary">
              <Plus size={16} /> New template
            </Link>
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-1.5">
        {TABS.map((tab) => {
          const active = status === tab;
          const label = tab === "ALL" ? "All templates" : tab.charAt(0) + tab.slice(1).toLowerCase();
          return (
            <Link
              key={tab}
              href={tab === "ALL" ? "/templates" : "/templates?status=" + tab}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[11.5px] font-medium transition",
                active ? "bg-[var(--ink)] text-white" : "bg-white text-[var(--muted)] ring-1 ring-[var(--line)] hover:text-[var(--ink)]"
              )}
            >
              {label}
              <span className={cn("rounded px-1 text-[9.5px] tabular-nums", active ? "bg-white/15 text-white/80" : "bg-[#f1f1e9] text-[var(--muted)]")}>
                {counts[tab] || 0}
              </span>
            </Link>
          );
        })}
        <div className="ml-auto hidden text-[10.5px] text-[var(--muted)] sm:block">
          {counts.ALL || 0} total · {counts.APPROVED || 0} approved
        </div>
      </div>

      {templates.length === 0 ? (
        <EmptyState
          icon={LayoutTemplate}
          title={status === "ALL" ? "No templates yet" : "No " + status.toLowerCase() + " templates"}
          description="Create a template with a clear purpose, relevant variables and a compliant opt-out. It will be submitted to Meta for review."
          action={
            <Link href="/templates/new" className="btn btn-primary">
              <Plus size={15} /> Create your first template
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
          {templates.map((template) => (
            <TemplateCard key={template.id} template={template} />
          ))}
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { title: "Clear purpose", text: "Utility templates for order or appointment updates get the fastest approvals." },
          { title: "Sample values", text: "Give every variable a realistic example. Meta reviews the rendered message." },
          { title: "Honest category", text: "Promotions belong in Marketing. Miscategorised templates get rejected." },
        ].map((tip) => (
          <div key={tip.title} className="rounded-xl border border-[var(--line)] bg-white/70 px-4 py-3.5">
            <p className="text-[11.5px] font-semibold text-[var(--ink)]">{tip.title}</p>
            <p className="mt-1 text-[10.5px] leading-relaxed text-[var(--muted)]">{tip.text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
