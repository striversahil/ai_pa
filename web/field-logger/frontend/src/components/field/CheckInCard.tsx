// CheckInCard — the gate for a field visit: pick the client, capture GPS, check in.
// The visit form is never rendered until check-in exists.
import { useEffect, useMemo, useState } from "react";
import { ChevronRight, MapPin, Plus, Search } from "lucide-react";
import type { FieldStore } from "../../hooks/useFieldStore";
import type { ClientChoice } from "../../lib/types";
import type { GeoFix } from "../../lib/geo";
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
  const [unitId, setUnitId] = useState("");
  const [isNew, setIsNew] = useState(false);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const detectedDistrict = store.location?.district || "";
  const activeState = store.activeState || "";
  const stateClients = activeState ? (store.clientsByState[activeState] ?? []) : [];

  useEffect(() => {
    if (activeState) void store.loadStateClients(activeState);
  }, [activeState, store.loadStateClients]);

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (term.length < 2 || picked) return [];
    return stateClients.filter((c) => matchClient(c, term)).slice(0, 80);
  }, [q, picked, stateClients]);

  const clientName = picked?.name ?? newName.trim();

  const pick = (hit: ClientChoice) => {
    setPicked(hit);
    setUnitId(hit.units?.length === 1 ? hit.units[0].id : "");
    setIsNew(false);
    setQ("");
    setNewName("");
  };
  const pickedUnit = picked?.units?.find((u) => u.id === unitId) ?? null;

  const startNew = () => {
    setPicked(null);
    setIsNew(true);
    setNewName(q.trim());
    setQ("");
  };

  const submit = async () => {
    if (!clientName) { setError("Pick the client you are visiting"); return; }
    if ((picked?.units?.length ?? 0) > 0 && !pickedUnit) { setError("Choose which unit / location you are visiting"); return; }
    setBusy(true);
    setError(null);
    try {
      // Timestamp at the tap; never wait for a fresh GPS fix or the network.
      const loc = store.location;
      // Use the latest known fix (even slightly stale) if present; a missing
      // fix is also fine — the timestamp is what matters.
      const fix: GeoFix | null = loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon)
        && (loc.lat !== 0 || loc.lon !== 0)
        ? { lat: loc.lat, lon: loc.lon, accuracy: loc.accuracy, capturedAt: loc.capturedAt }
        : null;
      await store.checkIn({
        clientId: picked?.id,
        clientName,
        clientType: picked?.typeBase ?? "",
        unitId: pickedUnit?.id ?? "",
        unitName: pickedUnit?.name ?? "",
        fix,
        capturedAt: new Date().toISOString(),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not check in");
    } finally {
      setBusy(false);
    }
  };

  const city = detectedDistrict || activeState || "detecting location";

  return (
    <Card className="form-card">
      <div className="form-card-head">
        <div><p className="eyebrow">Step 1 · Check in</p><h3>Which client are you visiting?</h3></div>
        <Badge tone={activeState ? "teal" : "warning"}><MapPin size={11} /> {city}</Badge>
      </div>
      <p className="muted" style={{ marginBottom: 12 }}>
        {activeState
          ? `Showing all clients in ${activeState}${detectedDistrict ? ` (detected district: ${detectedDistrict})` : ""}. Pick the mill or business, then tap Check in — the timestamp is saved instantly.`
          : "Choose your state above to load its complete client list. You can check in without waiting for GPS."}
      </p>

      {picked ? (
        <div className="picked-client">
          <span className="avatar avatar-md">{initials(picked.name)}</span>
          <div>
            <strong>{picked.name}</strong>
            <small>{[picked.city, picked.typeBase].filter(Boolean).join(" · ")}</small>
          </div>
          <Button variant="secondary" size="sm" onClick={() => { setPicked(null); setUnitId(""); }}>Change</Button>
        </div>
      ) : (
        <>
          {!activeState && (
            <div className="search-status" style={{ marginBottom: 8 }}>
              Pick your state from the card above to load its clients.
            </div>
          )}
          <div className="search-box">
            <Search size={16} />
            <input
              className="input"
              placeholder={activeState ? `Search all clients in ${activeState}…` : "Search client name…"}
              value={isNew ? newName : q}
              onChange={(e) => { setIsNew(false); setQ(e.target.value); setNewName(e.target.value); }}
              enterKeyHint="search"
              aria-label={activeState ? `Search all clients in ${activeState}` : "Search clients"}
            />
          </div>
          {!isNew && q.trim().length >= 2 && (
            <div className="search-results">
              {results.length === 0 && (
                <div className="search-status">
                  No match in {activeState || city}{store.online ? "." : " from the offline client list."}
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

      {picked && (picked.units?.length ?? 0) > 0 && (
        <Field label="Unit / location" required hint="Choose the unit you are visiting.">
          <select className="select" value={unitId} onChange={(e) => setUnitId(e.target.value)} style={{ marginTop: 8 }}>
            <option value="">Choose unit / location…</option>
            {(picked.units ?? []).map((u) => (
              <option key={u.id} value={u.id}>{[u.name, u.district, u.state].filter(Boolean).join(" — ")}</option>
            ))}
          </select>
        </Field>
      )}

      <p className="muted" style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid rgba(16,24,40,0.08)", fontSize: 11.5 }}>
        <MapPin size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} />
        The time is recorded the moment you tap Check in; GPS is added in the background when available.
      </p>

      {error && <Notice tone="error">{error}</Notice>}
      {store.syncError && <Notice tone="warning">Sync pending — {store.syncError}</Notice>}
      <div style={{ marginTop: 14 }}>
        <Button size="lg" className="btn-block" loading={busy} disabled={!clientName} icon={<MapPin size={18} />} onClick={() => void submit()}>
          {busy ? "Checking in…" : `Check in at ${clientName || "client"}`}
        </Button>
      </div>
    </Card>
  );
}
