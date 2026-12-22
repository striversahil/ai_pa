"use client";

// ImportModal — re-import the Zoho master extract (same shape as
// data/master_data.json) or a Customer Master JSON download. A matching
// Customer ID overwrites every field the file carries; business history, call
// logs and outstanding receivables are never touched. Rows missing from the
// file are never deleted.
import { useMemo, useRef, useState } from "react";
import { importMasterData } from "@/master-data/api";
import type { MasterImportResult } from "@/master-data/types";
import { Modal, PrimaryButton } from "./ui";
import ImportSchema from "./ImportSchema";

interface Preview {
  customers: number;
  regions: string[];
  summaryRows: number;
  bytes: number;
}

function previewOf(json: any, bytes: number): Preview {
  let customers = 0;
  const regions: string[] = [];
  const grouped = json?.regions;
  if (grouped && typeof grouped === "object" && !Array.isArray(grouped)) {
    for (const [region, list] of Object.entries(grouped)) {
      if (!Array.isArray(list)) continue;
      regions.push(region);
      customers += list.length;
    }
  } else {
    // Flat file (our own JSON export): no region blocks by design. Count the
    // distinct zones instead so the preview reflects what the import derives
    // (R1–R4 from zone; the server does the same in import-parse).
    const rows: any[] = Array.isArray(json?.customers)
      ? json.customers
      : Array.isArray(json)
        ? json
        : [];
    const zones = new Set<string>();
    for (const raw of rows) {
      const zone = String(raw?.Zone ?? raw?.zone ?? "").trim();
      if (zone) zones.add(zone);
    }
    customers = Array.isArray(json?.customers)
      ? json.customers.length
      : Array.isArray(json)
        ? json.length
        : json && typeof json === "object"
          ? 1
          : 0;
    regions.push(...[...zones].sort());
  }
  return {
    customers,
    regions: regions.sort(),
    summaryRows: Array.isArray(json?.summary) ? json.summary.length : 0,
    bytes,
  };
}

export default function ImportModal({
  open, onClose, onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (result: MasterImportResult) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [json, setJson] = useState<unknown>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MasterImportResult | null>(null);

  const preview = useMemo(
    () => (json ? previewOf(json as any, file?.size ?? 0) : null),
    [json, file],
  );

  const reset = () => {
    setFile(null);
    setJson(null);
    setParseError(null);
    setProgress(null);
    setError(null);
    setResult(null);
    setBusy(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const pick = async (f: File | null) => {
    setResult(null);
    setError(null);
    setParseError(null);
    setJson(null);
    setFile(f);
    if (!f) return;
    if (!/\.json$/i.test(f.name)) {
      setParseError("Choose the .json master extract (not CSV).");
      return;
    }
    try {
      const text = await f.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== "object") throw new Error("not a JSON object");
      setJson(parsed);
    } catch (e: any) {
      setParseError(`Could not read the file: ${e?.message || "invalid JSON"}`);
    }
  };

  const submit = async () => {
    if (!json) return;
    // A full book (8.7k rows) cannot upsert inside one Worker request — the
    // ~175 D1 batches exceed its time budget and die as a bare 503 with a
    // half-applied file. Slice the rows and POST each slice alone (a slice
    // is idempotent, so a failed slice is safe to retry), like the debtors
    // resumable paste.
    const rows: unknown[] = Array.isArray((json as any)?.customers)
      ? (json as any).customers
      : Array.isArray(json)
        ? (json as any)
        : json && typeof json === "object" && (json as any).regions && typeof (json as any).regions === "object"
          ? Object.values((json as any).regions as Record<string, unknown>).flatMap((list) =>
              Array.isArray(list) ? list : [],
            )
          : [json];
    const CHUNK = 1000;
    const slices: unknown[] = [];
    for (let i = 0; i < rows.length; i += CHUNK) slices.push({ customers: rows.slice(i, i + CHUNK) });
    setBusy(true);
    setError(null);
    setProgress(slices.length > 1 ? `Importing 1/${slices.length}…` : null);
    try {
      const total: MasterImportResult = {
        received: 0, inserted: 0, updated: 0, skipped: 0, regions: 0,
        fields: {
          contactPerson: 0, phones: 0, emails: 0, gstin: 0, city: 0,
          secondaryContacts: 0, shippingAddress: 0, billingAddress: 0,
          officeAddress: 0, factoryAddress: 0, latitude: 0, longitude: 0,
        },
        errors: [],
      };
      for (let i = 0; i < slices.length; i++) {
        if (slices.length > 1) setProgress(`Importing ${i + 1}/${slices.length}…`);
        const res = await importMasterData(slices[i]);
        total.received += res.received;
        total.inserted += res.inserted;
        total.updated += res.updated;
        total.skipped += res.skipped;
        total.regions = Math.max(total.regions, res.regions);
        if (res.fields && total.fields) {
          for (const key of Object.keys(total.fields) as (keyof NonNullable<MasterImportResult["fields"]>)[]) {
            (total.fields[key] as number) += Number(res.fields?.[key] ?? 0);
          }
        }
        if (res.errors.length) total.errors.push(...res.errors);
      }
      setProgress(null);
      setResult(total);
      onDone(total);
    } catch (e: any) {
      setProgress(null);
      setError(e?.message || "Import failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="Import customer master"
      subtitle="A matching Customer ID overwrites the record from the file — business history, call logs and outstanding are never touched."
      wide
      dismissable={!busy}
      footer={
        result ? (
          <div className="flex justify-end">
            <PrimaryButton onClick={close}>Done</PrimaryButton>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--text-tertiary)]">
                {progress ?? "JSON only · any size"}
              </span>
              <PrimaryButton onClick={submit} disabled={!json || busy}>
                {busy ? (progress ?? "Importing…") : "Import"}
              </PrimaryButton>
            </div>
        )
      }
    >
      {result ? (
        <div className="space-y-3">
          <p className="rounded-[var(--radius-control)] bg-[color-mix(in_srgb,var(--color-success)_12%,transparent)] px-3 py-2 text-label font-semibold text-[var(--color-success)]">
            Import complete — {result.received.toLocaleString("en-IN")} customers processed.
          </p>
          <div className="grid grid-cols-2 gap-2 text-label">
            {[
              ["Inserted", result.inserted],
              ["Updated", result.updated],
              ["Skipped (no id/name)", result.skipped],
              ["Regions", result.regions],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-[var(--radius-control)] bg-[var(--surface-soft)] px-3 py-2">
                <p className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">{label}</p>
                <p className="font-semibold text-[var(--text-primary)]">{Number(value).toLocaleString("en-IN")}</p>
              </div>
            ))}
          </div>
          {result.fields && (
            <p className="rounded-[var(--radius-control)] bg-[var(--surface-soft)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
              Carried by the file: {result.fields.contactPerson.toLocaleString("en-IN")} contact persons · {" "}
              {result.fields.phones.toLocaleString("en-IN")} with phone · {result.fields.emails.toLocaleString("en-IN")} with email · {" "}
              {result.fields.gstin.toLocaleString("en-IN")} with GSTIN · {result.fields.city.toLocaleString("en-IN")} with city
            </p>
          )}
          {result.errors.length > 0 && (
            <p className="rounded-[var(--radius-control)] bg-[color-mix(in_srgb,var(--color-warning)_12%,transparent)] px-3 py-2 text-[11px] text-[var(--color-warning)]">
              {result.errors.join(" · ")}
            </p>
          )}
          <p className="text-[11px] text-[var(--text-secondary)]">
            Business history, call logs and outstanding receivables were left untouched for every row.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[var(--radius-card)] border border-dashed border-[var(--color-zinc-300)] bg-[var(--surface-sunken)] px-4 py-8 text-center transition-colors hover:border-[var(--color-brand-indigo)]">
            <span className="text-2xl">📄</span>
            <span className="text-label font-semibold text-[var(--text-primary)]">
              {file ? file.name : "Choose the client-master .json export"}
            </span>
            <span className="text-[11px] text-[var(--text-secondary)]">
              {file ? `${(file.size / 1024 / 1024).toFixed(2)} MB` : "Click to browse — the file never leaves this request"}
            </span>
            <input
              ref={inputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => void pick(e.target.files?.[0] ?? null)}
            />
          </label>

          <ImportSchema />

          {parseError && (
            <p className="rounded-[var(--radius-control)] bg-[color-mix(in_srgb,var(--color-danger)_10%,transparent)] px-3 py-2 text-label text-[var(--color-danger)]">{parseError}</p>
          )}
          {error && (
            <p className="rounded-[var(--radius-control)] bg-[color-mix(in_srgb,var(--color-danger)_10%,transparent)] px-3 py-2 text-label text-[var(--color-danger)]">{error}</p>
          )}

          {preview && (
            <div className="rounded-[var(--radius-control)] border border-[var(--border-card)] px-3 py-2.5 text-label">
              <p className="font-semibold text-[var(--text-primary)]">
                {preview.customers.toLocaleString("en-IN")} customers in {preview.regions.length} region{preview.regions.length === 1 ? "" : "s"}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                {preview.regions.join(" · ") || "No region blocks found"}
                {preview.summaryRows ? ` · ${preview.summaryRows} summary rows` : ""}
              </p>
            </div>
          )}

          <ul className="list-disc space-y-1 pl-5 text-[11px] text-[var(--text-secondary)]">
            <li>Rows are matched on the Customer ID — a matching record is overwritten, not duplicated.</li>
            <li>Every field the file carries overwrites the UI-editable value, even when empty. A field the file omits keeps the stored value.</li>
            <li>Business history, call logs and outstanding receivables are never edited by an import.</li>
            <li>Rows missing from the file are kept, never deleted.</li>
          </ul>
        </div>
      )}
    </Modal>
  );
}
