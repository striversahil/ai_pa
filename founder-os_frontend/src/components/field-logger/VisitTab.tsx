"use client";

// components/field-logger/VisitTab.tsx — one visit, filed to the draft queue.
//
// Existing client (searched in the posted city only) or a new business name;
// the client type drives the extra questions from the Sales Controller schema.
// Region/city are never typed here — the server forces them from the posting.
import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import {
  fetchFieldSchema, fetchMyVisits, searchFieldClients, submitFieldVisit,
  type ClientChoice, type FieldMe, type SchemaSection,
} from "@/field-logger/api";

const INPUT = "w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100";
const LABEL = "block text-[10px] font-bold uppercase tracking-wider text-zinc-500";

function newVisitId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

export default function VisitTab({ token, me, onSubmitted }: {
  token: string; me: FieldMe; onSubmitted: () => void;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<ClientChoice[]>([]);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<ClientChoice | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [millName, setMillName] = useState("");
  const [clientType, setClientType] = useState("");
  const [sections, setSections] = useState<SchemaSection[]>([]);
  const [std, setStd] = useState({ keyContact: "", designation: "", phone: "" });
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [remarks, setRemarks] = useState("");
  const [day, setDay] = useState(me.today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState<Array<{ id: string; status: string; day: string }>>([]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (q.trim().length < 2 || picked) { setResults([]); return; }
      setSearching(true);
      searchFieldClients(token, q.trim())
        .then((out) => setResults(out.results ?? []))
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(t);
  }, [q, picked, token]);

  useEffect(() => {
    if (!clientType) { setSections([]); return; }
    fetchFieldSchema(token, clientType).then(
      (out) => setSections(out.sections ?? []),
      () => setSections([]),
    );
  }, [clientType, token]);

  useEffect(() => {
    fetchMyVisits(token).then(
      (out) => setHistory((out.visits ?? []).map((v: any) => ({ id: String(v.id), status: String(v.status), day: String(v.day ?? v.receivedAt ?? "").slice(0, 10) }))),
      () => undefined,
    );
  }, [token]);

  const pick = (hit: ClientChoice) => {
    setPicked(hit); setIsNew(false); setQ("");
    setMillName(hit.name);
    if (hit.typeBase) setClientType(hit.typeBase);
  };

  const startNew = () => {
    setPicked(null); setIsNew(true); setMillName(q.trim());
  };

  const submit = async () => {
    if (!millName.trim()) { setError("Name the business visited"); return; }
    if (!clientType) { setError("Pick the client type — it decides the extra questions"); return; }
    setBusy(true); setError(null); setNotice("");
    try {
      const out = await submitFieldVisit(token, {
        visitId: newVisitId(), day, millName: millName.trim(),
        keyContact: std.keyContact, designation: std.designation, phone: std.phone,
        clientType, extra, remarks,
      });
      setNotice(out.created ? `Visit filed — pending review (${out.draft.status}).` : "Already filed — kept the first copy.");
      setPicked(null); setIsNew(false); setMillName(""); setQ("");
      setStd({ keyContact: "", designation: "", phone: "" }); setExtra({}); setRemarks("");
      const fresh = await fetchMyVisits(token).catch(() => null);
      if (fresh) setHistory((fresh.visits ?? []).map((v: any) => ({ id: String(v.id), status: String(v.status), day: String(v.day ?? "").slice(0, 10) })));
      onSubmitted();
    } catch (e) { setError(e instanceof Error ? e.message : "Submit failed"); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <div>
        <label className={LABEL}>Business visited</label>
        {picked ? (
          <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/5 px-3 py-2">
            <div className="min-w-0"><p className="truncate text-sm font-semibold">{picked.name}</p>
              <p className="truncate text-[11px] text-zinc-500">{[picked.city, picked.typeBase].filter(Boolean).join(" · ")}</p></div>
            <button type="button" onClick={() => { setPicked(null); setMillName(""); }} className="shrink-0 bg-transparent border-0 text-xs font-bold text-indigo-500 cursor-pointer">Change</button>
          </div>
        ) : (
          <>
            <input className={`${INPUT} mt-1`} placeholder="Search name or phone…" value={isNew ? millName : q}
              onChange={(e) => { setIsNew(false); setQ(e.target.value); setMillName(e.target.value); }} />
            {q.trim().length >= 2 && !isNew && (
              <div className="mt-1 max-h-48 divide-y divide-zinc-200 overflow-y-auto rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                {searching && <p className="px-3 py-2 text-[11px] text-zinc-500">Searching {me.posting?.city}…</p>}
                {!searching && results.length === 0 && <p className="px-3 py-2 text-[11px] text-zinc-500">No match in {me.posting?.city}.</p>}
                {results.map((h) => (
                  <button type="button" key={h.id} onClick={() => pick(h)} className="block w-full cursor-pointer border-0 bg-transparent px-3 py-2 text-left">
                    <span className="block truncate text-sm font-semibold">{h.name}</span>
                    <span className="block truncate text-[11px] text-zinc-500">{[h.city, h.typeBase].filter(Boolean).join(" · ")}</span>
                  </button>
                ))}
              </div>
            )}
            {(q.trim() || isNew) && !picked && (
              <button type="button" onClick={() => (isNew ? setIsNew(false) : startNew())} className="mt-1 cursor-pointer border-0 bg-transparent p-0 text-[11px] font-bold text-indigo-500">
                {isNew ? "Search instead" : "New business — register it with this visit"}
              </button>
            )}
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className={LABEL}>Visit date</label>
          <input type="date" className={`${INPUT} mt-1`} value={day} max={me.today} onChange={(e) => setDay(e.target.value)} />
        </div>
        <div>
          <label className={LABEL}>Client type *</label>
          <select className={`${INPUT} mt-1`} value={clientType} onChange={(e) => { setClientType(e.target.value); setExtra({}); }}>
            <option value="">Pick…</option>
            {me.clientTypes.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
      </div>

      {isNew || !picked ? (
        <div className="grid grid-cols-2 gap-2">
          <div className="col-span-2"><label className={LABEL}>Business name *</label>
            <input className={`${INPUT} mt-1`} value={millName} onChange={(e) => setMillName(e.target.value)} placeholder="As on the board" /></div>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2">
        <div><label className={LABEL}>Key contact</label>
          <input className={`${INPUT} mt-1`} value={std.keyContact} onChange={(e) => setStd({ ...std, keyContact: e.target.value })} /></div>
        <div><label className={LABEL}>Phone</label>
          <input className={`${INPUT} mt-1`} value={std.phone} inputMode="tel" onChange={(e) => setStd({ ...std, phone: e.target.value })} /></div>
        <div className="col-span-2"><label className={LABEL}>Designation</label>
          <input className={`${INPUT} mt-1`} value={std.designation} onChange={(e) => setStd({ ...std, designation: e.target.value })} /></div>
      </div>

      {sections.map((s) => (
        <div key={s.key} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
          <p className="text-[11px] font-extrabold uppercase tracking-wide text-zinc-500">{s.title}</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {s.fields.map((f) => (
              <div key={f.key} className={f.type === "textarea" ? "col-span-2" : ""}>
                <label className={LABEL}>{f.label}{f.required ? " *" : ""}</label>
                {f.type === "select" && f.options.length > 0 ? (
                  <select className={`${INPUT} mt-1`} value={extra[f.key] ?? ""} onChange={(e) => setExtra({ ...extra, [f.key]: e.target.value })}>
                    <option value="">Pick…</option>
                    {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : f.type === "textarea" ? (
                  <textarea className={`${INPUT} mt-1`} rows={2} value={extra[f.key] ?? ""} onChange={(e) => setExtra({ ...extra, [f.key]: e.target.value })} />
                ) : (
                  <input className={`${INPUT} mt-1`} type={f.type === "number" || f.type === "integer" ? "number" : f.type === "date" ? "date" : "text"}
                    value={extra[f.key] ?? ""} onChange={(e) => setExtra({ ...extra, [f.key]: e.target.value })} />
                )}
              </div>
            ))}
          </div>
        </div>
      ))}

      <div>
        <label className={LABEL}>Remarks</label>
        <textarea className={`${INPUT} mt-1`} rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="What did you see, promise, collect?" />
      </div>

      {error && <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">{error}</p>}
      {notice && <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">{notice}</p>}
      <Button className="w-full" disabled={busy} onClick={() => void submit()}>{busy ? "Filing…" : "File visit for review"}</Button>

      {history.length > 0 && (
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-wide text-zinc-500">My visits</p>
          <ul className="mt-1 divide-y divide-zinc-200 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {history.slice(0, 10).map((v) => (
              <li key={v.id} className="flex items-center justify-between px-3 py-1.5 text-xs">
                <span>{v.day || "—"}</span>
                <span className="font-bold uppercase text-zinc-500">{v.status.replace(/_/g, " ")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
