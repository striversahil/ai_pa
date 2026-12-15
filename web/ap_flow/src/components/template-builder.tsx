"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  FileText,
  ImageIcon,
  Info,
  Link2,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  Phone,
  Plus,
  Save,
  Send,
  Trash2,
  Type,
  UploadCloud,
  Video,
  X,
} from "lucide-react";
import { extractVariables } from "@/lib/template-payload";
import type {
  ButtonType,
  HeaderType,
  TemplateButton,
  TemplateCategory,
  TemplateRecord,
} from "@/lib/types";
import { TemplatePreview } from "./template-preview";
import { cn } from "./ui";

const LANGUAGES = [
  { value: "en_US", label: "English (US)" },
  { value: "en_GB", label: "English (UK)" },
  { value: "en", label: "English" },
  { value: "hi", label: "Hindi" },
  { value: "mr", label: "Marathi" },
  { value: "ta", label: "Tamil" },
  { value: "te", label: "Telugu" },
  { value: "gu", label: "Gujarati" },
  { value: "bn", label: "Bengali" },
  { value: "es", label: "Spanish" },
  { value: "pt_BR", label: "Portuguese (BR)" },
  { value: "id", label: "Indonesian" },
  { value: "ar", label: "Arabic" },
  { value: "fr", label: "French" },
];

const HEADER_OPTIONS: Array<{ value: HeaderType; label: string; icon: typeof Type }> = [
  { value: "NONE", label: "None", icon: X },
  { value: "TEXT", label: "Text", icon: Type },
  { value: "IMAGE", label: "Image", icon: ImageIcon },
  { value: "VIDEO", label: "Video", icon: Video },
  { value: "DOCUMENT", label: "Document", icon: FileText },
];

const BUTTON_TYPES: Array<{ value: ButtonType; label: string }> = [
  { value: "QUICK_REPLY", label: "Quick reply" },
  { value: "URL", label: "Visit website" },
  { value: "PHONE_NUMBER", label: "Call number" },
  { value: "COPY_CODE", label: "Copy code" },
];

const MEDIA_UPLOAD_LIMIT = 1.6 * 1024 * 1024;
const IMAGE_COMPRESS_TARGET = 1.3 * 1024 * 1024;

function mediaAccept(type: HeaderType): string {
  if (type === "IMAGE") return "image/jpeg,image/png";
  if (type === "VIDEO") return "video/mp4,video/3gpp";
  if (type === "DOCUMENT") return "application/pdf";
  return "";
}

function formatBytes(value: number): string {
  if (value < 1024 * 1024) return Math.max(1, Math.round(value / 1024)) + " KB";
  return (value / (1024 * 1024)).toFixed(1) + " MB";
}

async function compressImage(file: File): Promise<File> {
  if (file.type === "image/gif" || file.size <= IMAGE_COMPRESS_TARGET) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      bitmap.close();
      return file;
    }
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();

    let blob: Blob | null = null;
    for (let quality = 0.86; quality >= 0.5; quality -= 0.12) {
      blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob && blob.size <= IMAGE_COMPRESS_TARGET) break;
    }
    if (!blob) return file;
    if (blob.size >= file.size && file.size <= MEDIA_UPLOAD_LIMIT) return file;
    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg" });
  } catch {
    return file;
  }
}

function Section({ step, title, description, children }: {
  step: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="app-card overflow-hidden">
      <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-900 text-[10.5px] font-semibold text-white">
          {step}
        </span>
        <div>
          <h2 className="text-[13.5px] font-semibold text-slate-900">{title}</h2>
          <p className="mt-0.5 text-[11px] text-slate-400">{description}</p>
        </div>
      </div>
      <div className="space-y-4 px-5 py-4">{children}</div>
    </section>
  );
}

export function TemplateBuilder({
  initial,
  mode,
}: {
  initial?: TemplateRecord;
  mode: "create" | "edit";
}) {
  const router = useRouter();
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [name, setName] = useState(initial?.name || "");
  const [language, setLanguage] = useState(initial?.language || "en_US");
  const [category, setCategory] = useState<TemplateCategory>(initial?.category || "MARKETING");
  const [headerType, setHeaderType] = useState<HeaderType>(initial?.header_type || "NONE");
  const [headerText, setHeaderText] = useState(initial?.header_text || "");
  const [mediaUrl, setMediaUrl] = useState(initial?.header_media_url || "");
  const [body, setBody] = useState(initial?.body_text || "");
  const [footer, setFooter] = useState(initial?.footer_text || "");
  const [buttons, setButtons] = useState<TemplateButton[]>(initial?.buttons || []);
  const [samples, setSamples] = useState<Record<string, string>>(initial?.samples || {});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<"draft" | "submit" | null>(null);
  const [mediaName, setMediaName] = useState("");
  const [mediaPreview, setMediaPreview] = useState("");
  const [uploading, setUploading] = useState(false);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const previewObjectUrl = useRef<string | null>(null);

  const variables = extractVariables(body);

  useEffect(() => {
    return () => {
      if (previewObjectUrl.current) URL.revokeObjectURL(previewObjectUrl.current);
    };
  }, []);

  function clearLocalPreview() {
    if (previewObjectUrl.current) {
      URL.revokeObjectURL(previewObjectUrl.current);
      previewObjectUrl.current = null;
    }
    setMediaPreview("");
  }

  function changeHeaderType(next: HeaderType) {
    if (next === headerType) return;
    setHeaderType(next);
    setMediaUrl("");
    setMediaName("");
    clearLocalPreview();
  }

  function removeMedia() {
    setMediaUrl("");
    setMediaName("");
    clearLocalPreview();
    if (mediaInputRef.current) mediaInputRef.current.value = "";
  }

  async function attachMedia(file: File) {
    setError("");
    if (!["IMAGE", "VIDEO", "DOCUMENT"].includes(headerType)) return;
    const accepted = mediaAccept(headerType).split(",");
    if (file.type && !accepted.includes(file.type)) {
      setError("Use a supported " + headerType.toLowerCase() + " file.");
      return;
    }
    if (!file.type) {
      setError("This file type is not supported.");
      return;
    }

    setUploading(true);
    try {
      const prepared = headerType === "IMAGE" ? await compressImage(file) : file;
      if (prepared.size > MEDIA_UPLOAD_LIMIT) {
        setError("That file is too large. Keep the sample under 1.6 MB.");
        return;
      }
      clearLocalPreview();
      const localUrl = URL.createObjectURL(prepared);
      previewObjectUrl.current = localUrl;
      setMediaPreview(localUrl);

      const form = new FormData();
      form.append("file", prepared);
      const response = await fetch("/api/media", { method: "POST", body: form });
      const data = (await response.json()) as { url?: string; filename?: string; error?: string };
      if (!response.ok || !data.url) {
        setError(data.error || "Could not upload that attachment.");
        clearLocalPreview();
        return;
      }
      setMediaUrl(data.url);
      setMediaName(data.filename || prepared.name);
    } catch {
      setError("Could not upload that attachment. Try again.");
      clearLocalPreview();
    } finally {
      setUploading(false);
      if (mediaInputRef.current) mediaInputRef.current.value = "";
    }
  }
  const positional = variables.length === 0 || variables.every((value) => /^\d+$/.test(value));

  function updateName(value: string) {
    setName(value.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 512));
  }

  function insertVariable() {
    if (!positional) {
      setError("Named variables are already in use. Type the next variable directly inside double braces, for example {{order_id}}.");
      return;
    }
    const numbers = variables.map(Number).filter((value) => !Number.isNaN(value));
    const next = numbers.length ? Math.max(...numbers) + 1 : 1;
    const token = "{{" + next + "}}";
    const element = bodyRef.current;
    if (element) {
      const start = element.selectionStart;
      const end = element.selectionEnd;
      const updated = body.slice(0, start) + token + body.slice(end);
      setBody(updated);
      requestAnimationFrame(() => {
        element.focus();
        element.setSelectionRange(start + token.length, start + token.length);
      });
    } else {
      setBody((value) => value + (value.endsWith(" ") || value.length === 0 ? "" : " ") + token);
    }
  }

  function addButton(type: ButtonType) {
    if (buttons.length >= 10) return;
    setButtons((value) => [...value, { type, text: "", url: type === "URL" ? "https://" : "", phone_number: "", example: "" }]);
  }

  function updateButton(index: number, patch: Partial<TemplateButton>) {
    setButtons((value) => value.map((button, position) => (position === index ? { ...button, ...patch } : button)));
  }

  function removeButton(index: number) {
    setButtons((value) => value.filter((_, position) => position !== index));
  }

  async function save(kind: "draft" | "submit") {
    setError("");
    if (!name.trim()) return setError("Give the template a name.");
    if (!body.trim()) return setError("Write the message body.");
    if (["IMAGE", "VIDEO", "DOCUMENT"].includes(headerType) && !mediaUrl.trim()) {
      return setError("Attach a " + headerType.toLowerCase() + " sample before saving this template.");
    }
    for (const variable of variables) {
      if (!samples[variable]?.trim()) return setError("Add a sample value for {{" + variable + "}}.");
    }
    setSaving(kind);
    const payload = {
      name,
      language,
      category,
      header_type: headerType,
      header_text: headerType === "TEXT" ? headerText : "",
      header_media_url: ["IMAGE", "VIDEO", "DOCUMENT"].includes(headerType) ? mediaUrl : "",
      body_text: body,
      footer_text: footer,
      buttons: buttons.filter((button) => button.text.trim()),
      samples,
      submit: kind === "submit",
    };
    try {
      const url = mode === "create" ? "/api/templates" : "/api/templates/" + initial?.id;
      const response = await fetch(url, {
        method: mode === "create" ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as { template?: TemplateRecord; error?: string };
      if (!response.ok || !data.template) {
        setError(data.error || "Could not save the template.");
        setSaving(null);
        return;
      }
      if (kind === "submit" && mode === "edit") {
        const submitResponse = await fetch("/api/templates/" + data.template.id + "/submit", { method: "POST" });
        const submitData = (await submitResponse.json()) as { error?: string };
        if (!submitResponse.ok) {
          setError(submitData.error || "Saved, but could not submit to Meta.");
          setSaving(null);
          return;
        }
      }
      router.push("/templates/" + data.template.id);
      router.refresh();
    } catch {
      setError("Could not reach the server. Try again.");
      setSaving(null);
    }
  }

  return (
    <div className="fade-up">
      <div className="mb-6 flex flex-col gap-4">
        <Link href={mode === "edit" && initial ? "/templates/" + initial.id : "/templates"} className="inline-flex w-fit items-center gap-1.5 text-[11.5px] font-medium text-slate-500 hover:text-slate-800">
          <ArrowLeft size={13} /> Back to templates
        </Link>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.15em] text-emerald-600">
              {mode === "create" ? "Template builder" : "Edit draft"}
            </p>
            <h1 className="text-[26px] font-semibold tracking-[-0.03em] text-slate-900">
              {mode === "create" ? "Create a WhatsApp template" : "Polish your draft"}
            </h1>
            <p className="mt-1.5 max-w-xl text-[12.5px] leading-relaxed text-slate-500">
              Build the message once. Meta reviews the exact content and sample values you submit here.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => save("draft")} disabled={saving !== null || uploading} className="btn btn-ghost">
              {saving === "draft" ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              Save draft
            </button>
            <button type="button" onClick={() => save("submit")} disabled={saving !== null || uploading} className="btn btn-primary">
              {saving === "submit" ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              Submit for review
            </button>
          </div>
        </div>
      </div>

      {error ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">
          <Info size={15} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss"><X size={14} /></button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(330px,0.85fr)]">
        <div className="space-y-4">
          <Section step="1" title="Name & category" description="Names are permanent after submission, so choose carefully.">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-[1.4fr_1fr]">
              <div>
                <label className="label" htmlFor="template-name">Template name</label>
                <input
                  id="template-name"
                  value={name}
                  onChange={(event) => updateName(event.target.value)}
                  className="input mono"
                  placeholder="order_shipped_update"
                />
                <p className="hint mt-1.5">Lowercase letters, numbers and underscores only.</p>
              </div>
              <div>
                <label className="label" htmlFor="template-language">Language</label>
                <div className="relative">
                  <select id="template-language" value={language} onChange={(event) => setLanguage(event.target.value)} className="select appearance-none pr-9">
                    {LANGUAGES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                  <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                </div>
              </div>
            </div>
            <div>
              <span className="label">Category</span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {[
                  { value: "MARKETING" as TemplateCategory, title: "Marketing", text: "Offers, launches, re-engagement. Requires opt-in." },
                  { value: "UTILITY" as TemplateCategory, title: "Utility", text: "Orders, appointments, account updates." },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setCategory(option.value)}
                    className={cn(
                      "rounded-xl border p-3.5 text-left transition",
                      category === option.value ? "border-emerald-400 bg-emerald-50/60 ring-1 ring-emerald-300" : "border-slate-200 bg-white hover:border-slate-300"
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-semibold text-slate-800">{option.title}</span>
                      <span className={cn("grid h-4 w-4 place-items-center rounded-full border", category === option.value ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300")}>
                        {category === option.value ? <Check size={10} strokeWidth={3} /> : null}
                      </span>
                    </div>
                    <p className="mt-1 text-[10.5px] leading-relaxed text-slate-400">{option.text}</p>
                  </button>
                ))}
              </div>
            </div>
          </Section>

          <Section step="2" title="Header" description="Optional. Media headers make offers stand out, but need a public HTTPS asset.">
            <div className="flex flex-wrap gap-1.5">
              {HEADER_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => changeHeaderType(option.value)}
                  disabled={uploading}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium transition",
                    headerType === option.value ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-500 hover:bg-slate-200/70"
                  )}
                >
                  <option.icon size={12} /> {option.label}
                </button>
              ))}
            </div>
            {headerType === "TEXT" ? (
              <div>
                <label className="label" htmlFor="header-text">Header text</label>
                <input id="header-text" value={headerText} onChange={(event) => setHeaderText(event.target.value)} maxLength={60} className="input" placeholder="Your order is on its way" />
                <p className="hint mt-1.5">{headerText.length}/60 · static text only</p>
              </div>
            ) : null}
            {["IMAGE", "VIDEO", "DOCUMENT"].includes(headerType) ? (
              <div>
                <label className="label">Sample {headerType.toLowerCase()}</label>
                <input
                  ref={mediaInputRef}
                  type="file"
                  accept={mediaAccept(headerType)}
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void attachMedia(file);
                  }}
                />
                {uploading ? (
                  <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-3">
                    <Loader2 size={17} className="shrink-0 animate-spin text-emerald-600" />
                    <div>
                      <p className="text-[12px] font-semibold text-emerald-900">Uploading your sample…</p>
                      <p className="mt-0.5 text-[10.5px] text-emerald-700">This file is stored privately and served over HTTPS for Meta review.</p>
                    </div>
                  </div>
                ) : mediaUrl ? (
                  <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-2.5">
                    {headerType === "IMAGE" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={mediaPreview || mediaUrl}
                        alt="Template header sample"
                        className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 object-cover"
                      />
                    ) : (
                      <div className="grid h-14 w-14 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500">
                        {headerType === "VIDEO" ? <Video size={20} /> : <FileText size={20} />}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11.5px] font-semibold text-slate-800">
                        {mediaName || (headerType === "DOCUMENT" ? "PDF attachment" : "Media sample attached")}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-[10px] text-emerald-700">
                        <Check size={10} /> Ready for Meta review
                      </p>
                      <div className="mt-1.5 flex items-center gap-2">
                        <button type="button" onClick={() => mediaInputRef.current?.click()} className="text-[10px] font-semibold text-emerald-700 hover:underline">
                          Replace
                        </button>
                        <span className="text-slate-300">·</span>
                        <button type="button" onClick={removeMedia} className="text-[10px] font-semibold text-slate-500 hover:text-rose-600">
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => mediaInputRef.current?.click()}
                    className="flex w-full items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-3.5 py-4 text-left transition hover:border-emerald-300 hover:bg-emerald-50/40"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-emerald-600 ring-1 ring-slate-200">
                      <UploadCloud size={18} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[12px] font-semibold text-slate-800">Attach {headerType.toLowerCase()} from your device</span>
                      <span className="mt-0.5 block text-[10.5px] text-slate-500">
                        {headerType === "IMAGE" ? "JPG, PNG, WebP or GIF" : headerType === "VIDEO" ? "MP4 or 3GP" : "PDF"} · under 1.6 MB
                      </span>
                    </span>
                    <Paperclip size={15} className="ml-auto shrink-0 text-slate-400" />
                  </button>
                )}
                <p className="hint mt-1.5">
                  Attach the exact sample Meta should review. Images are resized automatically when needed; no public URL required.
                </p>
                <details className="mt-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
                  <summary className="cursor-pointer select-none text-[10.5px] font-medium text-slate-500">Already have a hosted HTTPS URL?</summary>
                  <div className="relative mt-2">
                    <Link2 size={14} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      value={mediaUrl}
                      onChange={(event) => {
                        setMediaUrl(event.target.value);
                        setMediaName("");
                        clearLocalPreview();
                      }}
                      className="input pl-9"
                      placeholder="https://cdn.example.com/header.jpg"
                    />
                  </div>
                </details>
              </div>
            ) : null}
          </Section>

          <Section step="3" title="Message body" description="Use variables for personalisation. Keep enough fixed wording so the intent is clear.">
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="label mb-0" htmlFor="body-text">Body text</label>
                <div className="flex items-center gap-2">
                  <span className={cn("text-[10px] tabular-nums", body.length > 1024 ? "text-rose-500" : "text-slate-400")}>{body.length}/1024</span>
                  <button type="button" onClick={insertVariable} className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100">
                    <Plus size={10} /> Insert variable
                  </button>
                </div>
              </div>
              <textarea
                id="body-text"
                ref={bodyRef}
                value={body}
                onChange={(event) => setBody(event.target.value)}
                rows={8}
                className="textarea"
                placeholder="Hi {{1}}, your order {{2}} has shipped and will arrive by {{3}}."
              />
              <p className="hint mt-1.5">{"Numbered variables {{1}}, {{2}} are simplest. Named variables like {{order_id}} also work if used consistently."}</p>
            </div>

            {variables.length > 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="mb-2.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-500">Sample values</p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {variables.map((variable) => (
                    <div key={variable}>
                      <label className="mb-1 block text-[10.5px] font-medium text-slate-500" htmlFor={"sample-" + variable}>{"{{" + variable + "}}"}</label>
                      <input
                        id={"sample-" + variable}
                        value={samples[variable] || ""}
                        onChange={(event) => setSamples((value) => ({ ...value, [variable]: event.target.value }))}
                        className="input h-9 bg-white text-[12px]"
                        placeholder={variable === "1" ? "Aarav" : "Sample value"}
                      />
                    </div>
                  ))}
                </div>
                <p className="hint mt-2">Meta renders these examples when reviewing. Use realistic, non-promotional values.</p>
              </div>
            ) : null}

            <div>
              <label className="label" htmlFor="footer-text">Footer <span className="font-normal text-slate-400">(optional)</span></label>
              <input id="footer-text" value={footer} onChange={(event) => setFooter(event.target.value)} maxLength={60} className="input" placeholder="Reply STOP to opt out" />
              <p className="hint mt-1.5">{footer.length}/60 · good place for an opt-out reminder</p>
            </div>
          </Section>

          <Section step="4" title="Buttons" description="Up to 10 quick replies, 2 URL buttons, 1 call button and 1 copy-code button.">
            {buttons.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-5 text-center">
                <MessageSquarePlus size={18} className="mx-auto text-slate-300" />
                <p className="mt-2 text-[11.5px] text-slate-400">No buttons yet. A single clear action usually performs best.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {buttons.map((button, index) => (
                  <div key={index} className="rounded-xl border border-slate-200 bg-white p-3">
                    <div className="flex items-center gap-2">
                      <span className="grid h-6 w-6 place-items-center rounded-md bg-slate-100 text-[10px] font-semibold text-slate-500">{index + 1}</span>
                      <select
                        value={button.type}
                        onChange={(event) => updateButton(index, { type: event.target.value as ButtonType })}
                        className="select h-8 w-auto min-w-[132px] text-[11px]"
                      >
                        {BUTTON_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                      </select>
                      <button type="button" onClick={() => removeButton(index)} aria-label="Remove button" className="ml-auto grid h-7 w-7 place-items-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600">
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input value={button.text} onChange={(event) => updateButton(index, { text: event.target.value })} maxLength={25} className="input h-9 text-[12px]" placeholder="Button label" />
                      {button.type === "URL" ? (
                        <input value={button.url || ""} onChange={(event) => updateButton(index, { url: event.target.value })} className="input h-9 text-[12px]" placeholder="https://example.com/page" />
                      ) : button.type === "PHONE_NUMBER" ? (
                        <input value={button.phone_number || ""} onChange={(event) => updateButton(index, { phone_number: event.target.value })} className="input h-9 text-[12px]" placeholder="+919876543210" />
                      ) : button.type === "COPY_CODE" ? (
                        <input value={button.example || ""} onChange={(event) => updateButton(index, { example: event.target.value })} maxLength={20} className="input h-9 text-[12px]" placeholder="Sample code e.g. SAVE20" />
                      ) : (
                        <div className="flex h-9 items-center rounded-lg bg-slate-50 px-3 text-[10.5px] text-slate-400">Sends the reply back to your webhook</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              {BUTTON_TYPES.map((type) => (
                <button key={type.value} type="button" onClick={() => addButton(type.value)} disabled={buttons.length >= 10} className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[10.5px] font-medium text-slate-500 hover:border-slate-300 hover:text-slate-800 disabled:opacity-40">
                  <Plus size={10} /> {type.label}
                </button>
              ))}
            </div>
          </Section>
        </div>

        <aside className="xl:sticky xl:top-6 xl:self-start">
          <div className="app-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div>
                <p className="text-[11.5px] font-semibold text-slate-800">Live preview</p>
                <p className="mt-0.5 text-[10px] text-slate-400">How recipients will see it</p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-medium text-slate-500">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> WhatsApp
              </span>
            </div>
            <div className="flex justify-center bg-[#e9edf2] px-3 py-5">
              <TemplatePreview
                template={{
                  header_type: headerType,
                  header_text: headerText,
                  header_media_url: mediaPreview || mediaUrl,
                  header_media_name: mediaName,
                  body_text: body,
                  footer_text: footer,
                  buttons,
                  samples,
                }}
              />
            </div>
            <div className="space-y-2 px-4 py-3.5">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="text-slate-400">Variables</span>
                <span className="font-medium tabular-nums text-slate-600">{variables.length}</span>
              </div>
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="text-slate-400">Buttons</span>
                <span className="font-medium tabular-nums text-slate-600">{buttons.length}</span>
              </div>
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="text-slate-400">Estimated review</span>
                <span className="font-medium text-slate-600">5–30 minutes</span>
              </div>
            </div>
          </div>

          <div className="mt-3 rounded-xl border border-amber-200/70 bg-amber-50/70 px-4 py-3.5">
            <div className="flex items-start gap-2">
              <Info size={14} className="mt-0.5 shrink-0 text-amber-600" />
              <div>
                <p className="text-[11px] font-semibold text-amber-900">Approval checklist</p>
                <ul className="mt-1.5 space-y-1 text-[10.5px] leading-relaxed text-amber-800">
                  <li>• Honest category and clear sender intent</li>
                  <li>• No prohibited or misleading content</li>
                  <li>• Sample values match the variable purpose</li>
                  <li>• Opt-out wording on marketing messages</li>
                </ul>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
