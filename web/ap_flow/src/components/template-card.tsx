import Link from "next/link";
import { ArrowUpRight, ImageIcon, Type, FileText, ListChecks, Clock3 } from "lucide-react";
import { CategoryBadge, StatusBadge } from "./status";
import { relativeTime } from "@/lib/format";
import type { TemplateRecord } from "@/lib/types";

function headerLabel(template: TemplateRecord): { label: string; icon: typeof Type } {
  if (template.header_type === "IMAGE") return { label: "Image header", icon: ImageIcon };
  if (template.header_type === "VIDEO") return { label: "Video header", icon: ImageIcon };
  if (template.header_type === "DOCUMENT") return { label: "Document header", icon: FileText };
  if (template.header_type === "TEXT") return { label: "Text header", icon: Type };
  return { label: "No header", icon: Type };
}

export function TemplateCard({ template }: { template: TemplateRecord }) {
  const header = headerLabel(template);
  const HeaderIcon = header.icon;
  const preview = template.body_text.replace(/\n+/g, " ").slice(0, 145);
  const variableCount = (template.body_text.match(/{{\s*[a-zA-Z0-9_]+\s*}}/g) || []).length;

  return (
    <Link
      href={"/templates/" + template.id}
      className="app-card group flex flex-col overflow-hidden transition duration-200 hover:-translate-y-0.5 hover:border-[#d9ff57] hover:shadow-[0_20px_45px_-30px_rgba(20,20,18,0.4)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[#fbfbf7] px-4 py-2.5">
        <div className="flex items-center gap-1.5">
          <CategoryBadge category={template.category} />
          <span className="inline-flex items-center gap-1 text-[10px] text-[var(--muted)]">
            <HeaderIcon size={10} /> {header.label}
          </span>
        </div>
        <StatusBadge status={template.status} />
      </div>
      <div className="flex-1 px-4 pb-3 pt-3.5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="truncate text-[13.5px] font-semibold text-[var(--ink)]">{template.name}</h3>
          <ArrowUpRight size={14} className="mt-0.5 shrink-0 text-slate-300 transition group-hover:text-[#6b7f1a]" />
        </div>
        <p className="mt-2 line-clamp-3 min-h-[54px] text-[11.5px] leading-[1.55] text-[var(--muted)]">{preview}</p>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-md bg-[#f1f1e9] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--muted)]">
            {template.language}
          </span>
          {variableCount > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-[#f1f1e9] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--muted)]">
              {variableCount} variable{variableCount === 1 ? "" : "s"}
            </span>
          ) : null}
          {template.buttons.length > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-[#f1f1e9] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--muted)]">
              <ListChecks size={9} /> {template.buttons.length}
            </span>
          ) : null}
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-[var(--line)] px-4 py-2.5">
        <span className="inline-flex items-center gap-1 text-[10px] text-[var(--muted)]">
          <Clock3 size={10} /> Updated {relativeTime(template.updated_at)}
        </span>
        {template.status === "APPROVED" ? (
          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Ready to send
          </span>
        ) : template.status === "REJECTED" ? (
          <span className="text-[10px] font-medium text-rose-500">Needs edits</span>
        ) : template.status === "PENDING" ? (
          <span className="text-[10px] font-medium text-amber-600">Meta reviewing</span>
        ) : (
          <span className="text-[10px] font-medium text-slate-400">Draft</span>
        )}
      </div>
    </Link>
  );
}
