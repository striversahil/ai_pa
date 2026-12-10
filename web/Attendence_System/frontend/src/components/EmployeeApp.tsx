import { useEffect, useState } from "react";
import { AlertCircle, RefreshCw, ShieldCheck } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { clearDevice, loadDevice, saveDevice, type StoredDevice } from "../lib/storage";
import type { MeResponse, PairResponse } from "../lib/types";
import { Button, Logo, Spinner } from "./UI";
import PairScreen from "./employee/PairScreen";
import EmployeeHome from "./employee/EmployeeHome";

type View = "loading" | "pair" | "ready" | "error";

export default function EmployeeApp() {
  const [stored, setStored] = useState<StoredDevice | null>(() => loadDevice());
  const [view, setView] = useState<View>(stored ? "loading" : "pair");
  const [me, setMe] = useState<MeResponse | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [syncError, setSyncError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  async function fetchMe(device: StoredDevice, initial: boolean) {
    if (initial) setView("loading");
    else setRefreshing(true);
    setError("");
    setSyncError("");
    try {
      const data = await api.me(device.token, { label: device.label, pairedAt: device.pairedAt });
      setMe(data);
      setView("ready");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearDevice();
        setStored(null);
        setMe(null);
        setNotice("This device was unpaired or revoked. Ask HR for a fresh pairing code.");
        setView("pair");
      } else if (initial) {
        setError(err instanceof Error ? err.message : "Could not load your attendance.");
        setView("error");
      } else {
        setSyncError(err instanceof Error ? err.message : "Could not refresh attendance.");
      }
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    if (!stored) { setView("pair"); return; }
    void fetchMe(stored, true);
  }, [stored?.token]);

  function handlePaired(result: PairResponse) {
    const next: StoredDevice = {
      token: result.token,
      deviceId: result.device.id,
      employeeId: result.employee.id,
      employeeName: result.employee.name,
      label: result.device.label,
      pairedAt: result.device.pairedAt,
    };
    saveDevice(next);
    setNotice("");
    setStored(next);
    setView("loading");
  }

  function forgetDevice(message = "") {
    clearDevice();
    setStored(null);
    setMe(null);
    setError("");
    setNotice(message);
    setView("pair");
  }

  if (view === "loading") {
    return (
      <main className="center-screen">
        <Logo />
        <div className="center-card"><Spinner label="Verifying this device…" /><p>Checking your pairing and loading your attendance.</p></div>
      </main>
    );
  }

  if (view === "pair" || !stored) {
    return <PairScreen onPaired={handlePaired} notice={notice} />;
  }

  if (view === "error" || !me) {
    return (
      <main className="center-screen">
        <Logo />
        <div className="center-card error-card">
          <div className="center-icon"><AlertCircle size={24} /></div>
          <h1>We could not load attendance</h1>
          <p>{error || "The attendance server did not respond."}</p>
          <div className="row wrap" style={{ justifyContent: "center" }}>
            <Button icon={<RefreshCw size={16} />} onClick={() => void fetchMe(stored, true)}>Try again</Button>
            <Button variant="ghost" onClick={() => forgetDevice()}>Use another device</Button>
          </div>
          <small><ShieldCheck size={13} /> Your device token stays in this browser until you remove it.</small>
        </div>
      </main>
    );
  }

  return (
    <>
      {syncError && (
        <div className="app-toast app-toast-error" role="status">
          <span>{syncError}</span>
          <button onClick={() => setSyncError("")}>Dismiss</button>
        </div>
      )}
      <EmployeeHome
        me={me}
        token={stored.token}
        refreshing={refreshing}
        onRefresh={() => void fetchMe(stored, false)}
        onUnpair={() => forgetDevice()}
        onUnauthorized={() => forgetDevice("This device is no longer paired. Ask HR for a fresh code.")}
      />
    </>
  );
}
