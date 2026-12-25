// VisitForm — unlocked only by an active check-in. The client identity was
// chosen at check-in and is locked; this form collects the visit details,
// saves them locally as the staffer types, and queues the filing offline-first.
import { useEffect, useState } from "react";
import { Check, FileText } from "lucide-react";
import type { FieldStore } from "../../hooks/useFieldStore";
import type { LocalSession } from "../../lib/offline";
import { Badge, Button, Card, Field, Notice } from "../UI";

export default function VisitForm({ store, session }: { store: FieldStore; session: LocalSession }) {
  const saved = store.form;
  const [day, setDay] = useState(saved?.day || store.me?.today || new Date().toISOString().slice(0, 10));
  const [clientType, setClientType] = useState(saved?.clientType || session.clientType || "");
  const [std, setStd] = useState({
    keyContact: saved?.keyContact ?? "",
    designation: saved?.designation ?? "",
    phone: saved?.phone ?? "",
  });
  const [extra, setExtra] = useState<Record<string, string>>(saved?.extra ?? {});
  const [remarks, setRemarks] = useState(saved?.remarks ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sections = clientType ? (store.schemas[clientType] ?? []) : [];

  useEffect(() => {
    const timer = window.setTimeout(() => {
      store.saveForm({ day, clientType, keyContact: std.keyContact, designation: std.designation, phone: std.phone, extra, remarks });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [day, clientType, std.keyContact, std.designation, std.phone, extra, remarks]);

  const submit = async () => {
    if (!clientType) { setError("Pick the client type — it decides the extra questions"); return; }
    for (const section of sections) {
      for (const field of section.fields) {
        if (field.required && !String(extra[field.key] ?? "").trim()) {
          setError(`${field.label} is required`);
          return;
        }
      }
    }
    setBusy(true);
    setError(null);
    try {
      await store.submitVisitForm({ day, keyContact: std.keyContact, designation: std.designation, phone: std.phone, clientType, extra, remarks });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not file the visit");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack gap-16">
      <Card className="form-card">
        <div className="form-card-head">
          <div><p className="eyebrow">Step 2 · Visit details</p><h3>{session.clientName}</h3></div>
          <Badge tone="muted"><FileText size={11} /> Checked in</Badge>
        </div>
        <div className="form-grid">
          <Field label="Visit date" required>
            <input type="date" className="input" value={day} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDay(e.target.value)} />
          </Field>
          <Field label="Client type" required hint={session.clientType || session.clientId ? "Default from Customer Master — change only if needed." : "Pick the type for this new business."}>
            <select className="select" value={clientType} onChange={(e) => { setClientType(e.target.value); setExtra({}); }}>
              <option value="">Pick…</option>
              {(store.me?.clientTypes ?? []).map((t) => <option key={t} value={t}>{t}</option>)}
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
                      {f.options.map((o) => <option key={String(o)} value={String(o)}>{String(o)}</option>)}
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

      {!store.online && <Notice tone="info">No network — your check-in and visit are saved on this phone and will sync automatically.</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      <Button size="lg" className="btn-block" loading={busy} onClick={() => void submit()} icon={<Check size={18} />}>
        {store.online ? "File visit for review" : "Save visit on this phone"}
      </Button>
    </div>
  );
}
