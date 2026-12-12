// VisitTab — one visit, filed to the draft queue.
//
// Existing client (searched in the posted city only) or a new business name;
// the client type drives the extra questions from the Sales Controller schema.
// Region/city are never typed here — the server forces them from the posting.
import { useEffect, useState } from "react";
import {
  fetchSchema, fetchMyVisits, searchClients, submitVisit,
  type ClientChoice, type FieldMe,
} from "../../lib/api";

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
  const [sections, setSections] = useState<Array<{ key: string; title: string; fields: Array<{ key: string; label: string; type: string; options: string[]; required: boolean }> }>>([]);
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
      searchClients(token, q.trim())
        .then((out) => setResults(out.results ?? []))
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(t);
  }, [q, picked, token]);

  useEffect(() => {
    if (!clientType) { setSections([]); return; }
    fetchSchema(token, clientType).then(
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
      const out = await submitVisit(token, {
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
    <div style={{ display: "grid", gap: "0.75rem" }}>
      <div>
        <label className="fl-label">Business visited</label>
        {picked ? (
          <div className="fl-card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", borderColor: "#059669" }}>
            <div style={{ minWidth: 0 }}>
              <p style={{ margin: 0, fontWeight: 700 }}>{picked.name}</p>
              <p className="fl-meta">{[picked.city, picked.typeBase].filter(Boolean).join(" · ")}</p>
            </div>
            <button type="button" className="fl-chip" onClick={() => { setPicked(null); setMillName(""); }}>Change</button>
          </div>
        ) : (
          <>
            <input className="fl-input" placeholder="Search name or phone…" value={isNew ? millName : q}
              onChange={(e) => { setIsNew(false); setQ(e.target.value); setMillName(e.target.value); }} />
            {q.trim().length >= 2 && !isNew && (
              <div className="fl-card" style={{ marginTop: "0.25rem", maxHeight: "12rem", overflowY: "auto", padding: 0 }}>
                {searching && <p className="fl-meta" style={{ padding: "0.5rem 0.75rem" }}>Searching {me.posting?.city}…</p>}
                {!searching && results.length === 0 && <p className="fl-meta" style={{ padding: "0.5rem 0.75rem" }}>No match in {me.posting?.city}.</p>}
                {results.map((h) => (
                  <button type="button" key={h.id} onClick={() => pick(h)} className="fl-chip"
                    style={{ display: "block", width: "100%", textAlign: "left", border: 0, borderRadius: 0, padding: "0.5rem 0.75rem" }}>
                    <span style={{ display: "block", fontWeight: 700, fontSize: "0.85rem" }}>{h.name}</span>
                    <span className="fl-meta">{[h.city, h.typeBase].filter(Boolean).join(" · ")}</span>
                  </button>
                ))}
              </div>
            )}
            {(q.trim() || isNew) && !picked && (
              <button type="button" onClick={() => (isNew ? setIsNew(false) : startNew())}
                style={{ marginTop: "0.25rem", border: 0, background: "none", padding: 0, fontSize: "0.7rem", fontWeight: 800, color: "#4f46e5", cursor: "pointer" }}>
                {isNew ? "Search instead" : "New business — register it with this visit"}
              </button>
            )}
          </>
        )}
      </div>

      <div className="fl-grid2">
        <div>
          <label className="fl-label">Visit date</label>
          <input type="date" className="fl-input" value={day} max={me.today} onChange={(e) => setDay(e.target.value)} />
        </div>
        <div>
          <label className="fl-label">Client type *</label>
          <select className="fl-select" value={clientType} onChange={(e) => { setClientType(e.target.value); setExtra({}); }}>
            <option value="">Pick…</option>
            {me.clientTypes.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
      </div>

      {(isNew || !picked) && (
        <div>
          <label className="fl-label">Business name *</label>
          <input className="fl-input" value={millName} onChange={(e) => setMillName(e.target.value)} placeholder="As on the board" />
        </div>
      )}

      <div className="fl-grid2">
        <div>
          <label className="fl-label">Key contact</label>
          <input className="fl-input" value={std.keyContact} onChange={(e) => setStd({ ...std, keyContact: e.target.value })} />
        </div>
        <div>
          <label className="fl-label">Phone</label>
          <input className="fl-input" value={std.phone} inputMode="tel" onChange={(e) => setStd({ ...std, phone: e.target.value })} />
        </div>
      </div>
      <div>
        <label className="fl-label">Designation</label>
        <input className="fl-input" value={std.designation} onChange={(e) => setStd({ ...std, designation: e.target.value })} />
      </div>

      {sections.map((s) => (
        <div key={s.key} className="fl-card">
          <p className="fl-section-title">{s.title}</p>
          <div className="fl-grid2" style={{ marginTop: "0.5rem" }}>
            {s.fields.map((f) => (
              <div key={f.key} style={f.type === "textarea" ? { gridColumn: "1 / -1" } : undefined}>
                <label className="fl-label">{f.label}{f.required ? " *" : ""}</label>
                {f.type === "select" && f.options.length > 0 ? (
                  <select className="fl-select" value={extra[f.key] ?? ""} onChange={(e) => setExtra({ ...extra, [f.key]: e.target.value })}>
                    <option value="">Pick…</option>
                    {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : f.type === "textarea" ? (
                  <textarea className="fl-area" rows={2} value={extra[f.key] ?? ""} onChange={(e) => setExtra({ ...extra, [f.key]: e.target.value })} />
                ) : (
                  <input className="fl-input" type={f.type === "number" || f.type === "integer" ? "number" : f.type === "date" ? "date" : "text"}
                    value={extra[f.key] ?? ""} onChange={(e) => setExtra({ ...extra, [f.key]: e.target.value })} />
                )}
              </div>
            ))}
          </div>
        </div>
      ))}

      <div>
        <label className="fl-label">Remarks</label>
        <textarea className="fl-area" rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="What did you see, promise, collect?" />
      </div>

      {error && <p className="fl-error">{error}</p>}
      {notice && <p className="fl-ok">{notice}</p>}
      <button type="button" className="fl-btn" disabled={busy} onClick={() => void submit()}>
        {busy ? "Filing…" : "File visit for review"}
      </button>

      {history.length > 0 && (
        <div>
          <p className="fl-section-title">My visits</p>
          <ul className="fl-list">
            {history.slice(0, 10).map((v) => (
              <li key={v.id} className="fl-row">
                <span>{v.day || "—"}</span>
                <span className="fl-meta" style={{ textTransform: "uppercase", fontWeight: 800 }}>{v.status.replace(/_/g, " ")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
