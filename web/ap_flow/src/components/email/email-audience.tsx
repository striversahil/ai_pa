"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Ban, CheckCircle2, Loader2, Plus, Trash2, Users } from "lucide-react";
import type {
  EmailAudienceContact,
  EmailAudienceStats,
  EmailSuppressionRecord,
} from "@/lib/email-types";
import { formatDate, formatNumber } from "@/lib/format";
import { cn } from "../ui";

export function EmailAudience() {
  const [contacts, setContacts] = useState<EmailAudienceContact[]>([]);
  const [stats, setStats] = useState<EmailAudienceStats>({ total: 0, eligible: 0, suppressed: 0 });
  const [suppressions, setSuppressions] = useState<EmailSuppressionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [suppressEmail, setSuppressEmail] = useState("");
  const [suppressReason, setSuppressReason] = useState("manual opt-out");
  const [filter, setFilter] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [audienceRes, suppressRes] = await Promise.all([
        fetch("/api/email/audience", { cache: "no-store" }),
        fetch("/api/email/suppressions", { cache: "no-store" }),
      ]);
      const audienceData = (await audienceRes.json()) as {
        contacts?: EmailAudienceContact[];
        stats?: EmailAudienceStats;
        error?: string;
      };
      const suppressData = (await suppressRes.json()) as {
        suppressions?: EmailSuppressionRecord[];
        error?: string;
      };
      if (!audienceRes.ok || !audienceData.contacts || !audienceData.stats) {
        setError(audienceData.error || "Could not load email audience.");
        return;
      }
      if (!suppressRes.ok || !suppressData.suppressions) {
        setError(suppressData.error || "Could not load suppressions.");
        return;
      }
      setContacts(audienceData.contacts);
      setStats(audienceData.stats);
      setSuppressions(suppressData.suppressions);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function addContact() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/email/audience", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, company }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error || "Could not add the contact.");
        return;
      }
      setName("");
      setEmail("");
      setCompany("");
      setNotice("Contact added to the email audience.");
      await load();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  async function addSuppression() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/email/suppressions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: suppressEmail, reason: suppressReason }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error || "Could not add the suppression.");
        return;
      }
      setSuppressEmail("");
      setNotice("Email suppressed. Future campaigns will skip it.");
      await load();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  async function removeSuppression(target: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/email/suppressions?email=" + encodeURIComponent(target), {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error || "Could not remove the suppression.");
        return;
      }
      setNotice("Suppression removed for " + target + ".");
      await load();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  const filtered = useMemo(() => {
    const query = filter.trim().toLowerCase();
    if (!query) return contacts;
    return contacts.filter((contact) =>
      [contact.name, contact.email, contact.company || ""].some((value) => value.toLowerCase().includes(query))
    );
  }, [contacts, filter]);

  return (
    <div className="space-y-4">
      {error ? (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[11.5px] text-rose-700">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
        </div>
      ) : null}
      {notice ? (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[11.5px] text-emerald-800">
          <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
          <span className="flex-1">{notice}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <section className="app-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <Users size={14} className="text-slate-400" />
                  <h2 className="text-[13px] font-semibold text-slate-900">Email audience</h2>
                </div>
                <p className="mt-0.5 text-[10.5px] text-slate-400">
                  {formatNumber(stats.eligible)} eligible · {formatNumber(stats.suppressed)} suppressed ·{" "}
                  {formatNumber(stats.total)} total contacts with email
                </p>
              </div>
              <input
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                className="input w-full sm:w-56"
                placeholder="Search name, email or company"
              />
            </div>
            {loading && contacts.length === 0 ? (
              <div className="flex items-center justify-center gap-2 px-5 py-14 text-[12px] text-slate-400">
                <Loader2 size={15} className="animate-spin" /> Loading audience...
              </div>
            ) : filtered.length === 0 ? (
              <p className="px-5 py-10 text-center text-[12px] text-slate-400">
                No email contacts yet. Add one here, or capture leads with email through the Global Inbox and Marketplaces.
              </p>
            ) : (
              <div className="table-wrap max-h-[460px] overflow-y-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Contact</th>
                      <th>Email</th>
                      <th>Company</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((contact) => (
                      <tr key={contact.contact_id + ":" + contact.email}>
                        <td className="font-medium text-slate-800">{contact.name}</td>
                        <td className="mono text-[10.5px] text-slate-500">{contact.email}</td>
                        <td className="text-slate-500">{contact.company || "—"}</td>
                        <td>
                          {contact.suppressed ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-200/70">
                              <Ban size={10} /> {contact.suppression_reason || "suppressed"}
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200/70">
                              Eligible
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="app-card overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <Ban size={14} className="text-slate-400" />
                <h2 className="text-[13px] font-semibold text-slate-900">Suppression list</h2>
              </div>
              <p className="mt-0.5 text-[10.5px] text-slate-400">
                Unsubscribes, hard bounces and complaints land here automatically and are never emailed again.
              </p>
            </div>
            {suppressions.length === 0 ? (
              <p className="px-5 py-8 text-center text-[12px] text-slate-400">No suppressed email addresses.</p>
            ) : (
              <div className="table-wrap max-h-[320px] overflow-y-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Email</th>
                      <th>Reason</th>
                      <th>Source</th>
                      <th>Added</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {suppressions.map((item) => (
                      <tr key={item.id}>
                        <td className="mono text-[10.5px] text-slate-700">{item.email}</td>
                        <td className="text-slate-500">{item.reason}</td>
                        <td className="text-slate-500">{item.source}</td>
                        <td className="text-slate-400">{formatDate(item.created_at)}</td>
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={() => void removeSuppression(item.email)}
                            disabled={busy}
                            className="btn btn-ghost btn-sm text-rose-600"
                            title="Remove suppression"
                          >
                            <Trash2 size={12} /> Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <aside className="space-y-4">
          <section className="app-card overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3.5">
              <h2 className="text-[12px] font-semibold text-slate-900">Add email contact</h2>
            </div>
            <div className="space-y-2.5 px-4 py-4">
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="input"
                placeholder="Full name"
              />
              <input
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="input mono"
                placeholder="name@company.com"
              />
              <input
                value={company}
                onChange={(event) => setCompany(event.target.value)}
                className="input"
                placeholder="Company (optional)"
              />
              <button
                type="button"
                onClick={() => void addContact()}
                disabled={busy || !email.trim()}
                className="btn btn-primary w-full"
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                Add to audience
              </button>
              <p className="text-[10px] leading-relaxed text-slate-400">
                Creates a unified contact in the Global Inbox with the EMAIL channel identity.
              </p>
            </div>
          </section>

          <section className="app-card overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3.5">
              <h2 className="text-[12px] font-semibold text-slate-900">Suppress an email</h2>
            </div>
            <div className="space-y-2.5 px-4 py-4">
              <input
                value={suppressEmail}
                onChange={(event) => setSuppressEmail(event.target.value)}
                className="input mono"
                placeholder="name@company.com"
              />
              <input
                value={suppressReason}
                onChange={(event) => setSuppressReason(event.target.value)}
                className="input"
                placeholder="Reason"
              />
              <button
                type="button"
                onClick={() => void addSuppression()}
                disabled={busy || !suppressEmail.trim()}
                className={cn("btn w-full", "btn-dark")}
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Ban size={14} />}
                Suppress email
              </button>
              <p className="text-[10px] leading-relaxed text-slate-400">
                Manual suppression is respected immediately, including for campaigns already queued.
              </p>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
