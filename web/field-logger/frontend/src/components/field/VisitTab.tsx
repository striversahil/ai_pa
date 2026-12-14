// VisitTab — one visit, filed to the draft queue.
//
// Existing client (searched in the posted city only) or a new business name;
// the client type drives the extra questions from the Sales Controller schema.
// Region/city are never typed here — the server forces them from the posting.
import { useEffect, useState } from "react";
import { Check, ChevronRight, Loader2, MapPin, Plus, Search } from "lucide-react";
import {
  fetchSchema, fetchMyVisits, searchClients, submitVisit,
  type ClientChoice, type FieldMe,
} from "../../lib/api";
import { initials } from "../../lib/format";
import { Badge, Button, Card, Field, Notice } from "../UI";
import VisitHistoryCard from "./VisitHistoryCard";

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
    <div className="stack gap-16">
      <Card className="form-card">
        <div className="form-card-head">
          <div><p className="eyebrow">The client</p><h3>Who you visited</h3></div>
          <Badge tone="teal"><MapPin size={11} /> {me.posting?.city ?? "Your city"}</Badge>
        </div>

        {picked ? (
          <div className="picked-client">
            <span className="avatar avatar-md">{initials(picked.name)}</span>
            <div>
              <strong>{picked.name}</strong>
              <small>{[picked.city, picked.typeBase].filter(Boolean).join(" · ")}</small>
            </div>
            <Button variant="secondary" size="sm" onClick={() => { setPicked(null); setMillName(""); }}>Change</Button>
          </div>
        ) : (
          <>
            <div className="search-box">
              <Search size={16} />
              <input
                className="input"
                placeholder="Search name or phone…"
                value={isNew ? millName : q}
                onChange={(e) => { setIsNew(false); setQ(e.target.value); setMillName(e.target.value); }}
                enterKeyHint="search"
                aria-label="Search customers in your posted city"
              />
            </div>

            {q.trim().length >= 2 && !isNew && (
              <div className="search-results">
                {searching && <div className="search-status"><Loader2 className="spin" size={14} /> Searching {me.posting?.city}…</div>}
                {!searching && results.length === 0 && <div className="search-status">No match in {me.posting?.city}.</div>}
                {!searching && results.map((hit) => (
                  <button type="button" key={hit.id} onClick={() => pick(hit)} className="search-hit">
                    <span className="avatar avatar-sm">{initials(hit.name)}</span>
                    <span>
                      <strong>{hit.name}</strong>
                      <small>{[hit.city, hit.typeBase].filter(Boolean).join(" · ")}</small>
                    </span>
                    <ChevronRight size={15} />
                  </button>
                ))}
              </div>
            )}

            {(q.trim() || isNew) && !picked && (
              <button type="button" onClick={() => (isNew ? setIsNew(false) : startNew())} className="text-link field-link">
                {isNew ? <><Search size={13} /> Search instead</> : <><Plus size={13} /> New business — register it with this visit</>}
              </button>
            )}
          </>
        )}
      </Card>

      <Card className="form-card">
        <div className="form-card-head">
          <div><p className="eyebrow">The visit</p><h3>Visit details</h3></div>
        </div>
        <div className="form-grid">
          {(isNew || !picked) && (
            <div className="span-2">
              <Field label="Business name" required hint="As it appears on the board or visiting card.">
                <input className="input" value={millName} onChange={(e) => setMillName(e.target.value)} placeholder="As on the board" autoCapitalize="words" />
              </Field>
            </div>
          )}
          <Field label="Visit date" required>
            <input type="date" className="input" value={day} max={me.today} onChange={(e) => setDay(e.target.value)} />
          </Field>
          <Field label="Client type" required>
            <select className="select" value={clientType} onChange={(e) => { setClientType(e.target.value); setExtra({}); }}>
              <option value="">Pick…</option>
              {me.clientTypes.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="Key contact">
            <input className="input" value={std.keyContact} onChange={(e) => setStd({ ...std, keyContact: e.target.value })} autoCapitalize="words" />
          </Field>
          <Field label="Phone">
            <input className="input" value={std.phone} inputMode="tel" onChange={(e) => setStd({ ...std, phone: e.target.value })} />
          </Field>
          <div className="span-2">
            <Field label="Designation">
              <input className="input" value={std.designation} onChange={(e) => setStd({ ...std, designation: e.target.value })} autoCapitalize="words" />
            </Field>
          </div>
        </div>
      </Card>

      {sections.map((section) => (
        <Card key={section.key} className="form-card">
          <div className="form-card-head">
            <div><p className="eyebrow">Client type questions</p><h3>{section.title}</h3></div>
          </div>
          <div className="form-grid">
            {section.fields.map((f) => (
              <div key={f.key} className={f.type === "textarea" ? "span-2" : undefined}>
                <Field label={f.label} required={f.required}>
                  {f.type === "select" && f.options.length > 0 ? (
                    <select className="select" value={extra[f.key] ?? ""} onChange={(e) => setExtra({ ...extra, [f.key]: e.target.value })}>
                      <option value="">Pick…</option>
                      {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : f.type === "textarea" ? (
                    <textarea className="textarea" rows={3} value={extra[f.key] ?? ""} onChange={(e) => setExtra({ ...extra, [f.key]: e.target.value })} />
                  ) : (
                    <input
                      className="input"
                      type={f.type === "number" || f.type === "integer" ? "number" : f.type === "date" ? "date" : "text"}
                      value={extra[f.key] ?? ""}
                      onChange={(e) => setExtra({ ...extra, [f.key]: e.target.value })}
                    />
                  )}
                </Field>
              </div>
            ))}
          </div>
        </Card>
      ))}

      <Card className="form-card">
        <div className="form-card-head">
          <div><p className="eyebrow">Before you file</p><h3>Notes</h3></div>
        </div>
        <Field label="Remarks">
          <textarea className="textarea" rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="What did you see, promise, collect?" />
        </Field>
      </Card>

      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}
      <Button size="lg" className="btn-block" loading={busy} onClick={() => void submit()} icon={<Check size={18} />}>
        {busy ? "Filing…" : "File visit for review"}
      </Button>

      <VisitHistoryCard history={history} />
    </div>
  );
}
