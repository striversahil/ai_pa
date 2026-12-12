"use client";

// components/field-logger/FieldApp.tsx — the field staffer's phone.
//
// Pair once with the 6-digit code from the Sales Dashboard, then log visits
// against the posted city. The token lives in this browser only.
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui";
import {
  clearFieldDevice, readFieldDevice, saveFieldDevice, type FieldStoredDevice,
} from "@/field-logger/storage";
import {
  fetchFieldMe, pairFieldDevice, unpairFieldDevice, type FieldMe,
} from "@/field-logger/api";
import VisitTab from "./VisitTab";
import ExpenseTab from "./ExpenseTab";

function onlyDigits(raw: string): string {
  return raw.replace(/\D+/g, "").slice(0, 6);
}

export function FieldApp({ onExit }: { onExit?: () => void }) {
  const [device, setDevice] = useState<FieldStoredDevice | null>(() => readFieldDevice());
  const [me, setMe] = useState<FieldMe | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"visit" | "expenses">("visit");

  const load = useCallback(async (token: string) => {
    try {
      setMe(await fetchFieldMe(token));
      setError(null);
    } catch (e: any) {
      const message = String(e?.message ?? "");
      if (/Pair this phone again/i.test(message)) {
        clearFieldDevice();
        setDevice(null);
      }
      setError(message || "Could not reach the server");
    }
  }, []);

  useEffect(() => { if (device?.token) void load(device.token); }, [device?.token, load]);

  if (!device) return <PairOnField onExit={onExit} onPaired={(d) => { saveFieldDevice(d); setDevice(d); }} />;

  return (
    <div className="mx-auto flex min-h-screen max-w-sm flex-col gap-4 bg-zinc-50 p-5 dark:bg-zinc-950">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Field Logger</p>
          <h1 className="truncate text-lg font-bold text-zinc-900 dark:text-white">{me?.member.name ?? device.memberName}</h1>
          {me?.posting
            ? <p className="text-xs text-zinc-500">{me.posting.region} · {me.posting.city}</p>
            : <p className="text-xs text-amber-600">No city posting yet — ask for one before logging visits.</p>}
        </div>
        <button className="rounded-lg border border-zinc-300 px-2 py-1 text-xs text-zinc-500 dark:border-zinc-700" onClick={() => void load(device.token)}>Refresh</button>
      </header>

      <div className="flex gap-1 border-b border-zinc-200 dark:border-zinc-800">
        {(["visit", "expenses"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-xs font-bold capitalize transition ${tab === t ? "border-indigo-500 text-indigo-600 dark:text-indigo-400" : "border-transparent text-zinc-500"}`}
          >
            {t === "visit" ? "Client Visit" : "Expense"}
          </button>
        ))}
      </div>

      {error && <p className="text-center text-sm font-semibold text-rose-600 dark:text-rose-400">{error}</p>}

      {tab === "visit" ? (
        me?.posting
          ? <VisitTab token={device.token} me={me} onSubmitted={() => void load(device.token)} />
          : <p className="py-8 text-center text-xs text-zinc-500">Visits unlock as soon as your city posting is set.</p>
      ) : (
        me?.posting
          ? <ExpenseTab token={device.token} today={me.today} />
          : <p className="py-8 text-center text-xs text-zinc-500">Expenses unlock as soon as your city posting is set.</p>
      )}

      <div className="mt-auto flex flex-col gap-2">
        <button type="button" onClick={() => { void unpairFieldDevice(device.token).catch(() => undefined).finally(() => { clearFieldDevice(); setDevice(null); setMe(null); }); }} className="text-center text-xs text-zinc-500 underline">
          Unpair this phone
        </button>
        {onExit && (
          <button type="button" onClick={onExit} className="text-center text-xs text-zinc-500 underline">
            Back to the dashboard
          </button>
        )}
      </div>
    </div>
  );
}

function PairOnField({ onPaired, onExit }: { onPaired: (d: FieldStoredDevice) => void; onExit?: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await pairFieldDevice(onlyDigits(code), typeof navigator !== "undefined" ? navigator.platform : "web");
      onPaired({
        token: out.token, deviceId: out.device.id,
        memberId: out.member.id, memberName: out.member.name,
        label: out.device.label, pairedAt: new Date().toISOString(),
      });
    } catch (e: any) {
      setError(e?.message ?? "Pairing failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 bg-zinc-50 p-6 dark:bg-zinc-950">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Field Logger</p>
        <h1 className="text-xl font-bold text-zinc-900 dark:text-white">Pair this phone</h1>
        <p className="mt-1 text-sm text-zinc-500">Ask for a 6-digit code from the Sales Dashboard → Field Logger pairing.</p>
      </div>
      <input
        value={code}
        onChange={(e) => setCode(onlyDigits(e.target.value))}
        type="tel"
        inputMode="numeric"
        pattern="[0-9]*"
        maxLength={6}
        autoComplete="one-time-code"
        aria-label="6-digit pairing code"
        placeholder="123456"
        className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-center font-mono text-2xl tracking-[0.4em] text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
      />
      {error && <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">{error}</p>}
      <Button onClick={() => void submit()} disabled={busy || code.length !== 6}>{busy ? "Pairing…" : "Pair this phone"}</Button>
      {onExit && (
        <button type="button" onClick={onExit} className="text-center text-xs text-zinc-500 underline">
          Back to the dashboard
        </button>
      )}
    </div>
  );
}
