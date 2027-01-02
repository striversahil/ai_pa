// VisitForm — the client-visit write-up. During the visit or after check-out,
// the staffer can file / edit details until the report is confirmed. Check-in
// and check-out times/locations stay read-only in the session card above.
import { useEffect, useMemo, useState } from "react";
import { Camera, Check, ContactRound, FileText, Paperclip, Plus, Trash2 } from "lucide-react";
import type { FieldStore } from "../../hooks/useFieldStore";
import type { LocalAttachment, LocalSession, VisitFormContact } from "../../lib/offline";
import { contactsFromClient, emptyContact, formContactsToPayload, validateContacts } from "../../lib/contacts";
import { validateRequirementFollowUp } from "../../lib/validation";
import { Badge, Button, Card, Field, Notice } from "../UI";

const KIND_LABEL: Record<string, string> = { photo: "Photo", card: "Visiting card", file: "File" };

function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function VisitForm({ store, session }: { store: FieldStore; session: LocalSession }) {
  const saved = store.form;
  const existingVisit = session.visitId ? store.visits[session.visitId] : undefined;
  const [day, setDay] = useState(saved?.day || store.me?.today || new Date().toISOString().slice(0, 10));
  const [clientType, setClientType] = useState(saved?.clientType || session.clientType || "");
  const [contacts, setContacts] = useState<VisitFormContact[]>(() => (
    saved?.contacts?.length
      ? saved.contacts
      : [{ ...emptyContact(true), name: saved?.keyContact ?? "", designation: saved?.designation ?? "", phone: saved?.phone ?? "", email: saved?.email ?? "" }]
  ));
  const [extra, setExtra] = useState<Record<string, string>>(saved?.extra ?? {});
  const [remarks, setRemarks] = useState(saved?.remarks ?? "");
  const [hasRequirement, setHasRequirement] = useState<boolean>(saved?.hasRequirement ?? Boolean(saved?.requirement));
  const [requirement, setRequirement] = useState(saved?.requirement ?? "");
  const [nextFollowUpAt, setNextFollowUpAt] = useState(saved?.nextFollowUpAt ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const sections = clientType ? (store.schemas[clientType] ?? []) : [];
  const sessionAttachments = store.attachments.filter((att) => att.sessionId === session.id);
  const visitQueueError = store.queue.find((q) => (q.kind === "visit" || q.kind === "visit-update")
    && q.sessionId === session.id && q.error)?.error;

  const clientContacts = useMemo(() => {
    const all = [...store.clients, ...Object.values(store.clientsByDistrict ?? {}).flat(), ...Object.values(store.clientsByState ?? {}).flat()];
    const hit = session.clientId ? all.find((row) => row.id === session.clientId) : undefined;
    return contactsFromClient(hit?.contacts);
  }, [store.clients, store.clientsByDistrict, store.clientsByState, session.clientId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      store.saveForm({
        day, clientType,
        keyContact: contacts[0]?.name ?? "", designation: contacts[0]?.designation ?? "",
        phone: contacts[0]?.phone ?? "", email: contacts[0]?.email ?? "",
        extra, remarks, requirement: hasRequirement ? requirement : "",
        hasRequirement, nextFollowUpAt: hasRequirement ? nextFollowUpAt : nextFollowUpAt,
        contacts,
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [day, clientType, contacts, extra, remarks, hasRequirement, requirement, nextFollowUpAt]);

  const setContact = (index: number, patch: Partial<VisitFormContact>) => {
    setContacts((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const pickExisting = (index: number, key: string) => {
    const hit = clientContacts.find((row, i) => `${row.name}|${row.phone}|${row.email}|${i}` === key);
    if (!hit) return;
    setContact(index, {
      name: hit.name, designation: hit.designation, phone: hit.phone, email: hit.email,
      primary: index === 0,
    });
  };

  const addContact = () => {
    if (contacts.length >= 10) { setError("A visit supports up to 10 contacts"); return; }
    setContacts((prev) => [...prev, emptyContact(false)]);
  };

  const removeContact = (index: number) => {
    if (index === 0) return;
    setContacts((prev) => prev.filter((_, i) => i !== index));
  };

  const onFiles = async (files: FileList | null, kind: "photo" | "card" | "file") => {
    const list = Array.from(files ?? []);
    if (!list.length) return;
    setError(null);
    for (const file of list) {
      if (file.size > 20 * 1024 * 1024) { setError(`${file.name} is larger than 20 MB`); continue; }
      await store.addAttachment(session.id, file, kind);
    }
  };

  const submit = async () => {
    if (!day) { setError("Pick the visit date"); return; }
    if (!clientType) { setError("Pick the client type — it decides the extra questions"); return; }
    for (const section of sections) {
      for (const field of section.fields) {
        if (field.required && !String(extra[field.key] ?? "").trim()) {
          setError(`${field.label} is required`);
          return;
        }
      }
    }
    const contactError = validateContacts(contacts);
    if (contactError) { setError(contactError); return; }
    const check = validateRequirementFollowUp({
      requirement: hasRequirement ? requirement : "",
      nextFollowUpAt: hasRequirement ? nextFollowUpAt : nextFollowUpAt,
    });
    if (!check.ok) { setError(check.error); return; }
    if (hasRequirement && !requirement.trim()) { setError("Describe the client requirement"); return; }
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      const primary = contacts[0];
      const payloadContacts = formContactsToPayload(contacts);
      await store.submitVisitForm({
        day,
        clientType,
        keyContact: primary?.name ?? "",
        designation: primary?.designation ?? "",
        phone: primary?.phone ?? "",
        email: primary?.email ?? "",
        extra,
        fields: {},
        requirement: hasRequirement ? check.requirement : "",
        nextFollowUpAt: hasRequirement ? check.nextFollowUpAt : check.nextFollowUpAt,
        remarks,
        contacts: payloadContacts.map((row) => ({
          name: row.name, designation: row.designation,
          phone: row.phones?.[0] ?? "", email: row.emails?.[0] ?? "", primary: !!row.primary,
        })),
      });
      setNotice(existingVisit ? "Visit changes saved." : "Visit saved — it will sync for review.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the visit");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack gap-16">
      <Card className="form-card">
        <div className="form-card-head">
          <div>
            <p className="eyebrow">{existingVisit ? "Visit details · editable" : "Step 2 · Visit details"}</p>
            <h3>{session.clientName}</h3>
          </div>
          <Badge tone={session.status === "completed" ? "muted" : "teal"}>
            <FileText size={11} /> {existingVisit ? "Edit visit" : session.status === "completed" ? "After check-out" : "Checked in"}
          </Badge>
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
        </div>
      </Card>

      <Card className="form-card">
        <div className="form-card-head">
          <div><p className="eyebrow">Who you met</p><h3>Contacts</h3></div>
          <Badge tone="muted"><ContactRound size={11} /> {contacts.length}</Badge>
        </div>
        <div className="stack gap-12">
          {contacts.map((contact, index) => (
            <div key={index} className={`contact-row ${index === 0 ? "contact-primary" : ""}`.trim()}>
              <div className="contact-row-head">
                <strong>{index === 0 ? "Primary contact" : `Additional contact ${index}`}</strong>
                {clientContacts.length > 0 ? (
                  <select
                    className="select contact-pick"
                    value=""
                    onChange={(e) => { pickExisting(index, e.target.value); e.target.value = ""; }}
                    aria-label={`Pick existing contact for ${index === 0 ? "primary" : `contact ${index}`}`}
                  >
                    <option value="">Choose from client master…</option>
                    {clientContacts.map((row, i) => {
                      const key = `${row.name}|${row.phone}|${row.email}|${i}`;
                      return <option key={key} value={key}>{row.name || "Unnamed"}{row.designation ? ` · ${row.designation}` : ""}</option>;
                    })}
                  </select>
                ) : null}
                {index > 0 ? (
                  <button type="button" className="chip-btn" onClick={() => removeContact(index)} aria-label="Remove contact">
                    <Trash2 size={13} /> Remove
                  </button>
                ) : null}
              </div>
              <div className="form-grid">
                <Field label="Name">
                  <input className="input" value={contact.name} onChange={(e) => setContact(index, { name: e.target.value })} autoCapitalize="words" />
                </Field>
                <Field label="Designation" required>
                  <input className="input" value={contact.designation} onChange={(e) => setContact(index, { designation: e.target.value })} autoCapitalize="words" />
                </Field>
                <Field label="Phone">
                  <input className="input" value={contact.phone} inputMode="tel" onChange={(e) => setContact(index, { phone: e.target.value })} />
                </Field>
                <Field label="Email (optional)">
                  <input className="input" value={contact.email} inputMode="email" autoCapitalize="none" onChange={(e) => setContact(index, { email: e.target.value })} />
                </Field>
              </div>
            </div>
          ))}
          {contacts.length < 10 ? (
            <Button variant="secondary" icon={<Plus size={15} />} onClick={addContact}>Add another contact</Button>
          ) : null}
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
          <div><p className="eyebrow">Visit outcome</p><h3>Requirement &amp; follow-up</h3></div>
        </div>
        <div className="choice-row" role="group" aria-label="Client has an active requirement">
          <button type="button" className={`choice-btn ${hasRequirement ? "active" : ""}`.trim()}
            onClick={() => { setHasRequirement(true); setNextFollowUpAt(""); }}>
            Yes — active requirement
          </button>
          <button type="button" className={`choice-btn ${!hasRequirement ? "active" : ""}`.trim()}
            onClick={() => { setHasRequirement(false); setRequirement(""); }}>
            No active requirement
          </button>
        </div>
        {hasRequirement ? (
          <div className="stack gap-12" style={{ marginTop: 12 }}>
            <Field label="Requirement" required hint="What the client wants — kept separate from visit notes.">
              <textarea className="textarea" rows={3} value={requirement} onChange={(e) => setRequirement(e.target.value)} placeholder="e.g. 2 roller mills, 4 tph capacity, quote requested" />
            </Field>
            <Field label="Next follow-up date (optional)">
              <input type="date" className="input" value={nextFollowUpAt} onChange={(e) => setNextFollowUpAt(e.target.value)} />
            </Field>
          </div>
        ) : (
          <div style={{ marginTop: 12 }}>
            <Field label="Next follow-up date" required hint="No active requirement — pick the date to follow up.">
              <input type="date" className="input" value={nextFollowUpAt} onChange={(e) => setNextFollowUpAt(e.target.value)} />
            </Field>
          </div>
        )}
      </Card>

      <Card className="form-card">
        <div className="form-card-head">
          <div><p className="eyebrow">Your notes</p><h3>Notes</h3></div>
        </div>
        <Field label="Visit notes" hint="What did you see, promise, collect? Added to Customer Master notes on merge.">
          <textarea className="textarea" rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="What did you see, promise, collect?" />
        </Field>
      </Card>

      <Card className="form-card">
        <div className="form-card-head">
          <div><p className="eyebrow">Proof</p><h3>Photos, visiting cards &amp; files</h3></div>
          <Badge tone="muted"><Paperclip size={11} /> {sessionAttachments.length}</Badge>
        </div>
        <div className="attach-actions">
          <label className="attach-btn">
            <Camera size={16} /> Photo
            <input type="file" accept="image/*" capture="environment" multiple hidden
              onChange={(e) => { void onFiles(e.target.files, "photo"); e.target.value = ""; }} />
          </label>
          <label className="attach-btn">
            <ContactRound size={16} /> Visiting card
            <input type="file" accept="image/*" multiple hidden
              onChange={(e) => { void onFiles(e.target.files, "card"); e.target.value = ""; }} />
          </label>
          <label className="attach-btn">
            <FileText size={16} /> File
            <input type="file" accept="image/*,application/pdf" multiple hidden
              onChange={(e) => { void onFiles(e.target.files, "file"); e.target.value = ""; }} />
          </label>
        </div>
        {sessionAttachments.length > 0 ? (
          <div className="attach-list">
            {sessionAttachments.map((att: LocalAttachment) => (
              <div key={att.localId} className="attach-chip">
                <span className="attach-chip-main">
                  <strong>{att.name}</strong>
                  <small>{KIND_LABEL[att.kind] ?? "File"} · {sizeLabel(att.bytes)} · {
                    att.status === "synced" ? "Uploaded" : att.status === "uploading" ? "Uploading…"
                      : att.status === "error" ? `Failed: ${att.error ?? "upload error"}` : "Queued"
                  }</small>
                </span>
                <button type="button" className="chip-btn" onClick={() => void store.removeAttachment(att.localId)} aria-label={`Remove ${att.name}`}>
                  <Trash2 size={12} /> Remove
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted" style={{ fontSize: 11.5, marginTop: 8 }}>Add photos of the mill, the visiting card or any quotation file.</p>
        )}
      </Card>

      {!store.online && <Notice tone="info">No network — your visit and attachments are saved on this phone and will sync automatically.</Notice>}
      {visitQueueError && <Notice tone="error">Visit not accepted: {visitQueueError}. Fix the details and save again.</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      <Button size="lg" className="btn-block" loading={busy} onClick={() => void submit()} icon={<Check size={18} />}>
        {existingVisit
          ? (store.online ? "Save visit changes" : "Save changes on this phone")
          : (store.online ? "File visit for review" : "Save visit on this phone")}
      </Button>
    </div>
  );
}
