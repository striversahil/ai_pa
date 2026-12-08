"use client";

import { useState } from "react";
import { manageAiProvider } from "@/api/ai-providers";
import { parseModels } from "@/ai-gateway/models";
import { parseHeaders } from "@/ai-gateway/headers";

const INPUT = "px-3 py-2 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg outline-none focus:border-brand-indigo text-[11px] font-mono text-[var(--text-primary)] disabled:opacity-50 w-full";

/** Create a provider (one account, 1..12 models) with its first keys in ONE atomic call. */
export function NewProviderForm({ existing, onChanged, onError }: {
 existing: string[];
 onChanged: () => void;
 onError: (m: string | null) => void;
}) {
 const [id, setId] = useState("");
 const [baseUrl, setBaseUrl] = useState("");
 const [modelsText, setModelsText] = useState("");
 const [headersText, setHeadersText] = useState("");
 const [keys, setKeys] = useState("");
 const [busy, setBusy] = useState(false);
 const models = parseModels(modelsText);
 const valid = id.trim() !== "" && !existing.some((e) => e.toLowerCase() === id.trim().toLowerCase())
 && baseUrl.trim() !== "" && models.length > 0;

 const submit = async () => {
 setBusy(true); onError(null);
 try {
 await manageAiProvider("upsert-provider", {
 id: id.trim(), baseUrl: baseUrl.trim(), model: models[0], models,
 headers: parseHeaders(headersText),
 keys: keys.split(/[,\n]/).map((k) => k.trim()).filter(Boolean).map((key) => ({ key })),
 });
 setId(""); setBaseUrl(""); setModelsText(""); setHeadersText(""); setKeys("");
 onChanged();
 } catch (e: any) { onError(e?.message ?? "Save failed"); }
 finally { setBusy(false); }
 };

 return (
 <div className="rounded-lg border border-dashed border-[var(--border-card)] p-3 space-y-2">
 <p className="text-xs font-extrabold text-[var(--text-primary)]">Add provider</p>
 <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
 <label className="block">
 <span className="text-[10px] font-bold text-[var(--text-tertiary)]">ID</span>
 <input value={id} disabled={busy} onChange={(e) => setId(e.target.value)} spellCheck={false} placeholder="my-free-1" className={INPUT} />
 </label>
 <label className="block">
 <span className="text-[10px] font-bold text-[var(--text-tertiary)]">Base URL</span>
 <input value={baseUrl} disabled={busy} onChange={(e) => setBaseUrl(e.target.value)} spellCheck={false} placeholder="https://.../v1" className={INPUT} />
 </label>
 </div>
 <label className="block">
 <span className="text-[10px] font-bold text-[var(--text-tertiary)]">Models (one per line, rotation order — up to 12)</span>
 <textarea value={modelsText} disabled={busy} onChange={(e) => setModelsText(e.target.value)} rows={3} spellCheck={false}
 placeholder={"org/model\norg/model-2"} className={`${INPUT} resize-y`} />
 </label>
 <label className="block">
 <span className="text-[10px] font-bold text-[var(--text-tertiary)]">Default headers (optional — one <span className="font-mono">Name: value</span> per line)</span>
 <textarea value={headersText} disabled={busy} onChange={(e) => setHeadersText(e.target.value)} rows={2} spellCheck={false}
 placeholder={"HTTP-Referer: https://app.example.com\nX-Title: Founder OS"} className={`${INPUT} resize-y`} />
 <span className="block text-[10px] text-[var(--text-tertiary)] mt-1">
 Sent with every request to this provider (OpenAI-compatible SDK <span className="font-mono">default_headers</span>). Authorization / Content-Type are owned by the gateway.
 </span>
 </label>
 <input value={keys} disabled={busy} onChange={(e) => setKeys(e.target.value)} spellCheck={false}
 placeholder="API keys, comma or newline separated (1–10)…" className={INPUT} />
 <button type="button" disabled={busy || !valid || keys.trim() === ""} onClick={() => void submit()}
 className="px-3 py-2 bg-brand-indigo text-white font-bold text-[11px] rounded-lg cursor-pointer border-0 disabled:opacity-40">
 Add provider + keys
 </button>
 </div>
 );
}
