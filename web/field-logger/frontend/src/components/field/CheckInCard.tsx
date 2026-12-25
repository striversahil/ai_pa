// CheckInCard — the gate for a field visit: pick the client, capture GPS, check in.
// The visit form is never rendered until check-in exists.
import { useMemo, useState } from "react";
import { ChevronRight, LocateFixed, MapPin, Plus, Search } from "lucide-react";
import type { FieldStore } from "../../hooks/useFieldStore";
import type { ClientChoice } from "../../lib/types";
import { getFreshFix, type GeoFix } from "../../lib/geo";
import { initials } from "../../lib/format";
import { Badge, Button, Card, Field, Notice } from "../UI";

function matchClient(client: ClientChoice, term: string): boolean {
  const needle = term.toLowerCase();
  return [client.name, client.company, client.city, client.typeBase]
    .some((value) => String(value ?? "").toLowerCase().includes(needle));
}

export default function CheckInCard({ store }: { store: FieldStore }) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<ClientChoice | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [newName, setNewName] = useState("");
  const [fix, setFix] = useState<GeoFix | null>(null);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const detectedDistrict = store.location?.district || "";
  const districtClients = detectedDistrict
    ? (store.clientsByDistrict[detectedDistrict] ?? [])
    : [];

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (term.length < 2 || picked) return [];
    return districtClients.filter((c) => matchClient(c, term)).slice(0, 20);
  }, [q, picked, districtClients]);

  const clientName = picked?.name ?? newName.trim();

  const locate = async () => {
    setLocating(true);
    setError(null);
    try {
      const next = await getFreshFix();
      setFix(next);
      await store.updateLocation(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read your location");
      setFix(null);
    } finally {
      setLocating(false);
    }
  };

  const pick = (hit: ClientChoice) => {
    setPicked(hit);
    setIsNew(false);
    setQ("");
    setNewName("");
  };

  const startNew = () => {
    setPicked(null);
    setIsNew(true);
    setNewName(q.trim());
    setQ("");
  };

  const submit = async () => {
    if (!clientName) { setError("Pick the client you are visiting"); return; }
    if (!fix) { setError("Capture your location at the client before checking in"); return; }
    setBusy(true);
    setError(null);
    try {
      await store.checkIn({
        clientId: picked?.id,
        clientName,
        clientType: picked?.typeBase ?? "",
        fix,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not check in");
    } finally {
      setBusy(false);
    }
  };

  const city = detectedDistrict || "detecting district";
  const areaLabel = [detectedDistrict, store.location?.area, store.location?.state].filter(Boolean).join(" · ");

  return (
    <Card className="form-card">
      <div className="form-card-head">
        <div><p className="eyebrow">Step 1 · Check in</p><h3>Which client are you visiting?</h3></div>
        <Badge tone={detectedDistrict ? "teal" : "warning"}><MapPin size={11} /> {city}</Badge>
      </div>
      <p className="muted" style={{ marginBottom: 12 }}>
        {detectedDistrict
          ? `Clients in ${areaLabel || detectedDistrict}. Pick the mill or business, capture your location at the client, then check in.`
          : "Capture your location first — your current district is detected automatically and its clients appear here."}
      </p>

      {picked ? (
        <div className="picked-client">
          <span className="avatar avatar-md">{initials(picked.name)}</span>
          <div>
            <strong>{picked.name}</strong>
            <small>{[picked.city, picked.typeBase].filter(Boolean).join(" · ")}</small>
          </div>
          <Button variant="secondary" size="sm" onClick={() => { setPicked(null); }}>Change</Button>
        </div>
      ) : (
        <>
          {!detectedDistrict && (
            <div className="search-status" style={{ marginBottom: 8 }}>
              Location is needed to detect your district and load its clients.
            </div>
          )}
          <div className="search-box">
            <Search size={16} />
            <input
              className="input"
              placeholder={detectedDistrict ? `Search clients in ${detectedDistrict}…` : "Search client name…"}
              value={isNew ? newName : q}
              onChange={(e) => { setIsNew(false); setQ(e.target.value); setNewName(e.target.value); }}
              enterKeyHint="search"
              aria-label="Search clients in your detected district"
            />
          </div>
          {!isNew && q.trim().length >= 2 && (
            <div className="search-results">
              {results.length === 0 && (
                <div className="search-status">
                  No match in {city}{store.online ? "." : " from the offline client list."}
                </div>
              )}
              {results.map((hit) => (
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
              {isNew ? <><Search size={13} /> Search client list instead</> : <><Plus size={13} /> New business — check in under this name</>}
            </button>
          )}
          {isNew && (
            <Field label="New business name" required hint="As it appears on the board or visiting card.">
              <input
                className="input"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="As on the board"
                autoCapitalize="words"
                style={{ marginTop: 8 }}
              />
            </Field>
          )}
        </>
      )}

      <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid rgba(16,24,40,0.08)" }}>
        {fix ? (
          <p className="muted" style={{ marginBottom: 10, fontSize: 11.5 }}>
            <LocateFixed size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />
            Location captured · ±{Math.round(fix.accuracy)} m · {new Date(fix.capturedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </p>
        ) : (
          <p className="muted" style={{ marginBottom: 10, fontSize: 11.5 }}>
            Location is read while this screen is open. Allow location when Chrome asks.
          </p>
        )}
        <div className="row wrap" style={{ gap: 8 }}>
          <Button variant="secondary" loading={locating} icon={<LocateFixed size={16} />} onClick={() => void locate()}>
            {fix ? "Refresh location" : "Use my location"}
          </Button>
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {store.syncError && <Notice tone="warning">Sync pending — {store.syncError}</Notice>}
      <div style={{ marginTop: 14 }}>
        <Button size="lg" className="btn-block" loading={busy} disabled={!clientName || !fix} icon={<MapPin size={18} />} onClick={() => void submit()}>
          Check in at {clientName || "client"}
        </Button>
      </div>
    </Card>
  );
}
