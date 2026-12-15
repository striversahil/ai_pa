import { ExternalLink, FileText, ImageIcon, Play } from "lucide-react";
import { previewBody } from "@/lib/template-payload";
import type { HeaderType, TemplateButton } from "@/lib/types";

export interface PreviewTemplate {
  name?: string;
  header_type: HeaderType;
  header_text?: string | null;
  header_media_url?: string | null;
  header_media_name?: string | null;
  body_text: string;
  footer_text?: string | null;
  buttons?: TemplateButton[];
  samples?: Record<string, string>;
}

export function TemplatePreview({ template }: { template: PreviewTemplate }) {
  const samples = template.samples || {};
  const body = previewBody(template.body_text || "", samples) || "Your message preview will appear here.";
  const buttons = template.buttons || [];
  return (
    <div className="phone-shell w-full max-w-[340px]">
      <div className="phone-screen">
        <div className="flex items-center gap-2.5 bg-[#075E54] px-3.5 pb-3 pt-4 text-white">
          <div className="grid h-8 w-8 place-items-center rounded-full bg-white/15 text-[11px] font-bold">WF</div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-semibold">ap_flow</p>
            <p className="text-[9.5px] text-white/65">online</p>
          </div>
          <div className="flex gap-1">
            <span className="h-1 w-1 rounded-full bg-white/70" />
            <span className="h-1 w-1 rounded-full bg-white/70" />
            <span className="h-1 w-1 rounded-full bg-white/70" />
          </div>
        </div>
        <div className="min-h-[330px] px-3 py-4" style={{ backgroundColor: "#efeae2" }}>
          <div className="mb-2 flex justify-center">
            <span className="rounded-md bg-[#fdf3d8] px-2 py-0.5 text-[8.5px] font-medium text-[#8a6d3b]">TODAY</span>
          </div>
          <div className="wa-bubble overflow-hidden text-[#111b21]">
            {template.header_type === "IMAGE" && template.header_media_url ? (
              <img
                src={template.header_media_url}
                alt="Template header"
                className="h-36 w-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : null}
            {template.header_type === "VIDEO" && template.header_media_url ? (
              <div className="relative grid h-36 w-full place-items-center bg-slate-800 text-white">
                <Play size={26} />
                <span className="absolute bottom-2 left-2 rounded bg-black/45 px-1.5 py-0.5 text-[9px]">Video header</span>
              </div>
            ) : null}
            {template.header_type === "DOCUMENT" && template.header_media_url ? (
              <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2.5">
                <div className="grid h-8 w-8 place-items-center rounded bg-rose-50 text-rose-500">
                  <FileText size={15} />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-medium text-slate-700">{template.header_media_name || "Attachment.pdf"}</p>
                  <p className="text-[9px] text-slate-400">PDF document</p>
                </div>
              </div>
            ) : null}
            <div className="px-3 pb-2 pt-2.5">
              {template.header_type === "TEXT" && template.header_text ? (
                <p className="mb-1.5 text-[12px] font-bold leading-snug text-[#111b21]">{template.header_text}</p>
              ) : null}
              <p className="whitespace-pre-line text-[12px] leading-[1.55] text-[#111b21]">{body}</p>
              {template.footer_text ? (
                <p className="mt-2 text-[9.5px] leading-snug text-[#667781]">{template.footer_text}</p>
              ) : null}
              <div className="mt-1 flex justify-end">
                <span className="text-[8.5px] text-[#667781]">12:42 PM</span>
              </div>
            </div>
          </div>
          {buttons.length > 0 ? (
            <div className="mt-1.5 overflow-hidden rounded-lg bg-white shadow-sm">
              {buttons.map((button, index) => (
                <div
                  key={index}
                  className="flex items-center justify-center gap-1.5 border-b border-slate-100 px-2 py-2 text-[11px] font-medium text-[#00a884] last:border-b-0"
                >
                  {button.type === "URL" ? <ExternalLink size={11} /> : null}
                  {button.type === "COPY_CODE" ? <span className="mono text-[9px]">{button.example || "CODE"}</span> : null}
                  {button.text || "Button"}
                </div>
              ))}
            </div>
          ) : null}
          <div className="mt-2 flex justify-end pr-1">
            <div className="flex items-center gap-1 rounded-full bg-white/80 px-2 py-0.5 text-[8.5px] text-[#667781]">
              <ImageIcon size={8} /> Template message
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 bg-[#f0f2f5] px-3 py-2.5">
          <div className="flex-1 rounded-full bg-white px-3 py-1.5 text-[9.5px] text-slate-400">Message</div>
          <div className="grid h-7 w-7 place-items-center rounded-full bg-[#00a884] text-white">
            <span className="text-[10px]">➤</span>
          </div>
        </div>
      </div>
    </div>
  );
}
