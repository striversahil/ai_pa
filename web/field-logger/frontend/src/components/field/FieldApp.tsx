// FieldApp — the field staffer's phone. Pair once, then log visits against
// the posted city. The token lives in this browser only.
import { useCallback, useEffect, useState } from "react";
import { clearDevice, readDevice, saveDevice, type FieldStoredDevice } from "../../lib/storage";
import { fetchMe, unpairDevice, type FieldMe } from "../../lib/api";
import PairScreen from "./PairScreen";
import VisitTab from "./VisitTab";
import ExpenseTab from "./ExpenseTab";

export default function FieldApp() {
  const [device, setDevice] = useState<FieldStoredDevice | null>(() => readDevice());
  const [me, setMe] = useState<FieldMe | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"visit" | "expenses">("visit");

  const load = useCallback(async (token: string) => {
    try {
      setMe(await fetchMe(token));
      setError(null);
    } catch (e: any) {
      const message = String(e?.message ?? "");
      if (/Pair this phone again/i.test(message)) {
        clearDevice();
        setDevice(null);
      }
      setError(message || "Could not reach the server");
    }
  }, []);

  useEffect(() => { if (device?.token) void load(device.token); }, [device?.token, load]);

  if (!device) return <PairScreen onPaired={(d) => { saveDevice(d); setDevice(d); }} />;

  return (
    <div className="fl-wrap">
      <header>
        <p className="fl-eyebrow">Field Logger</p>
        <h1 className="fl-title">{me?.member.name ?? device.memberName}</h1>
        {me?.posting
          ? <p className="fl-sub">{me.posting.region} · {me.posting.city}</p>
          : <p className="fl-sub warn">No city posting yet — ask for one before logging visits.</p>}
      </header>

      <div className="fl-tabs">
        {(["visit", "expenses"] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)}
            className={`fl-tab${tab === t ? " active" : ""}`}>
            {t === "visit" ? "Client Visit" : "Expense"}
          </button>
        ))}
        <span className="fl-spacer" />
        <button type="button" className="fl-tab" onClick={() => void load(device.token)}>Refresh</button>
      </div>

      {error && <p className="fl-error">{error}</p>}

      {tab === "visit" ? (
        me?.posting
          ? <VisitTab token={device.token} me={me} onSubmitted={() => void load(device.token)} />
          : <p className="fl-sub">Visits unlock as soon as your city posting is set.</p>
      ) : (
        me?.posting
          ? <ExpenseTab token={device.token} today={me.today} />
          : <p className="fl-sub">Expenses unlock as soon as your city posting is set.</p>
      )}

      <span className="fl-spacer" />
      <button
        type="button"
        className="fl-btn ghost"
        onClick={() => {
          void unpairDevice(device.token).catch(() => undefined).finally(() => {
            clearDevice(); setDevice(null); setMe(null);
          });
        }}
      >
        Unpair this phone
      </button>
    </div>
  );
}
