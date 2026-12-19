"use client";

import { useEffect, useMemo, useState } from "react";
import { KeyRound, Loader2, Search, ShieldCheck, Webhook } from "lucide-react";
import { cn } from "./ui";

interface OpenApiOperation {
  summary?: string;
  description?: string;
  tags?: string[];
  security?: unknown[];
  "x-apflow-scope"?: string;
  parameters?: Array<{ name: string; in: string; required?: boolean }>;
  requestBody?: { content?: Record<string, unknown> };
  responses?: Record<string, unknown>;
}

interface OpenApiDocument {
  info?: { title?: string; version?: string; description?: string };
  paths?: Record<string, Record<string, OpenApiOperation>>;
}

interface Endpoint {
  method: string;
  path: string;
  tag: string;
  operation: OpenApiOperation;
}

const METHOD_TONE: Record<string, string> = {
  GET: "bg-sky-50 text-sky-700 ring-sky-200",
  POST: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  PUT: "bg-amber-50 text-amber-700 ring-amber-200",
  PATCH: "bg-violet-50 text-violet-700 ring-violet-200",
  DELETE: "bg-rose-50 text-rose-700 ring-rose-200",
};

export function ApiDocs() {
  const [spec, setSpec] = useState<OpenApiDocument | null>(null);
  const [search, setSearch] = useState("");
  const [tag, setTag] = useState("All");
  const [selected, setSelected] = useState<string>("");

  useEffect(() => {
    fetch("/api/openapi.json")
      .then((response) => response.json())
      .then((data: OpenApiDocument) => {
        setSpec(data);
        setSelected("");
      })
      .catch(() => setSpec({ paths: {} }));
  }, []);

  const endpoints = useMemo<Endpoint[]>(() => {
    const out: Endpoint[] = [];
    for (const [path, methods] of Object.entries(spec?.paths || {})) {
      for (const [method, operation] of Object.entries(methods)) {
        if (!operation || typeof operation !== "object") continue;
        out.push({
          method: method.toUpperCase(),
          path,
          tag: operation.tags?.[0] || "Other",
          operation,
        });
      }
    }
    return out.sort((a, b) => a.tag.localeCompare(b.tag) || a.path.localeCompare(b.path));
  }, [spec]);

  const tags = useMemo(() => ["All", ...new Set(endpoints.map((item) => item.tag))], [endpoints]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return endpoints.filter((item) => {
      if (tag !== "All" && item.tag !== tag) return false;
      if (!term) return true;
      return (
        item.path.toLowerCase().includes(term) ||
        item.method.toLowerCase().includes(term) ||
        (item.operation.summary || "").toLowerCase().includes(term)
      );
    });
  }, [endpoints, search, tag]);

  const activeKey = selected || (filtered[0] ? filtered[0].method + " " + filtered[0].path : "");
  const active = filtered.find((item) => item.method + " " + item.path === activeKey) || filtered[0] || null;

  if (!spec) {
    return (
      <div className="app-card flex items-center justify-center gap-2 px-5 py-16 text-[12px] text-slate-400">
        <Loader2 size={15} className="animate-spin" /> Loading API specification...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="app-card px-4 py-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800"><KeyRound size={13} /> Authentication</p>
          <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">
            Send <code>Authorization: Bearer apf_live_...</code> on every <code>/api/v1</code> request. Create keys in Settings → API &amp; Webhooks.
          </p>
        </div>
        <div className="app-card px-4 py-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800"><ShieldCheck size={13} /> Scopes</p>
          <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">
            Each operation lists its required scope. An <code>admin</code> key can call every endpoint. WhatsApp sends require <code>whatsapp:send</code>.
          </p>
        </div>
        <div className="app-card px-4 py-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800"><Webhook size={13} /> Webhooks</p>
          <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">
            Outbound events are signed with <code>X-Apflow-Signature: sha256=HMAC(secret, timestamp + &quot;.&quot; + body)</code>.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[240px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="input pl-9"
            placeholder="Search endpoints, e.g. whatsapp/messages or template"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <a href="/api/openapi.json" target="_blank" rel="noreferrer" className="btn btn-ghost h-9 px-3 text-[11px]">
          OpenAPI 3.1 JSON
        </a>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {tags.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setTag(item)}
            className={cn(
              "rounded-lg px-2.5 py-1.5 text-[10.5px] font-medium ring-1 transition",
              tag === item ? "bg-[#141412] text-white ring-[#141412]" : "bg-white text-slate-500 ring-slate-200"
            )}
          >
            {item}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[380px_minmax(0,1fr)]">
        <div className="app-card max-h-[720px] overflow-y-auto p-2 scroll-thin">
          {filtered.length === 0 ? (
            <p className="px-3 py-8 text-center text-[11.5px] text-slate-400">No endpoints match.</p>
          ) : (
            filtered.map((item) => {
              const key = item.method + " " + item.path;
              const isActive = active && key === active.method + " " + active.path;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelected(key)}
                  className={cn(
                    "mb-1 flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition",
                    isActive ? "bg-[var(--brand-soft)]" : "hover:bg-slate-50"
                  )}
                >
                  <span className={cn("mt-0.5 w-[52px] shrink-0 rounded px-1 py-0.5 text-center text-[8.5px] font-bold ring-1", METHOD_TONE[item.method] || "bg-slate-100 text-slate-600 ring-slate-200")}>
                    {item.method}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="mono block break-all text-[10px] text-slate-700">{item.path}</span>
                    <span className="mt-0.5 block truncate text-[10px] text-slate-400">{item.operation.summary}</span>
                  </span>
                </button>
              );
            })
          )}
        </div>

        {active ? (
          <div className="app-card overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn("rounded px-2 py-0.5 text-[9.5px] font-bold ring-1", METHOD_TONE[active.method] || "bg-slate-100 text-slate-600 ring-slate-200")}>
                  {active.method}
                </span>
                <code className="mono break-all text-[12px] font-semibold text-slate-900">{active.path}</code>
              </div>
              <p className="mt-2 text-[12.5px] font-semibold text-slate-800">{active.operation.summary}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{active.operation.description}</p>
              <div className="mt-2 flex flex-wrap gap-2 text-[10px]">
                <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-600">{active.tag}</span>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-600">
                  scope: {active.operation["x-apflow-scope"] || "public"}
                </span>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-600">
                  {active.operation.security?.length === 0 ? "no auth" : "Bearer auth"}
                </span>
              </div>
            </div>
            <div className="space-y-4 px-5 py-4 text-[11px]">
              {active.operation.parameters && active.operation.parameters.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Parameters</p>
                  <div className="flex flex-wrap gap-1.5">
                    {active.operation.parameters.map((param) => (
                      <span key={param.in + param.name} className="mono rounded-md bg-slate-50 px-2 py-1 text-[10px] text-slate-600 ring-1 ring-slate-200">
                        {param.name} <span className="text-slate-400">({param.in}{param.required ? ", required" : ""})</span>
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
              {active.operation.requestBody ? (
                <div>
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Request body</p>
                  <pre className="overflow-x-auto rounded-xl bg-[#141412] p-3 text-[10px] leading-relaxed text-slate-200 scroll-thin">
{JSON.stringify(active.operation.requestBody, null, 2)}
                  </pre>
                </div>
              ) : null}
              <div>
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Responses</p>
                <div className="flex flex-wrap gap-1.5">
                  {Object.keys(active.operation.responses || {}).map((code) => (
                    <span
                      key={code}
                      className={cn(
                        "rounded-md px-2 py-1 text-[10px] font-semibold ring-1",
                        code.startsWith("2") ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-slate-50 text-slate-500 ring-slate-200"
                      )}
                    >
                      {code}
                    </span>
                  ))}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[10.5px] leading-relaxed text-slate-500">
                Full request/response examples, schemas and webhook verification samples are in <code>API.md</code> in the repository.
                Success responses use <code>{`{ data, meta? }`}</code>; errors use <code>{`{ error: { code, message, details? } }`}</code>.
              </div>
            </div>
          </div>
        ) : (
          <div className="app-card px-5 py-16 text-center text-[12px] text-slate-400">Select an endpoint to inspect it.</div>
        )}
      </div>
    </div>
  );
}
