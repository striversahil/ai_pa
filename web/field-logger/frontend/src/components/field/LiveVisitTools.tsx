// LiveVisitTools — shares this phone's foreground GPS while the app is open
// and asks the on-demand optimizer for the best next district by road.
import { useEffect, useState } from "react";
import { LocateFixed, Navigation } from "lucide-react";
import { fetchNextVisit, sendFieldLocation, type FieldLocationInput, type NextVisitResult } from "../../lib/api";
import { Badge, Button, Card, Notice } from "../UI";

interface GeoFix extends FieldLocationInput {
  capturedAt: string;
}

function kmLabel(meters: number): string {
  const km = Number(meters || 0) / 1000;
  return `${km >= 100 ? Math.round(km) : km.toFixed(1)} km`;
}

function timeLabel(seconds: number): string {
  const mins = Math.max(1, Math.round(Number(seconds || 0) / 60));
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)} h ${mins % 60} min`;
}

function distanceBetween(a: GeoFix, b: GeoFix): number {
  const lat = (a.lat - b.lat) * 111000;
  const lon = (a.lon - b.lon) * 111000 * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
  return Math.sqrt(lat * lat + lon * lon);
}

export default function LiveVisitTools({ token }: { token: string }) {
  const [fix, setFix] = useState<GeoFix | null>(null);
  const [status, setStatus] = useState<"idle" | "watching" | "denied" | "unavailable">("idle");
  const [result, setResult] = useState<NextVisitResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<string | null>(null);

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setStatus("unavailable");
      return;
    }
    let watchId: number | null = null;
    let lastSentAt = 0;
    let lastFix: GeoFix | null = null;
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const next: GeoFix = {
          lat: Number(pos.coords.latitude),
          lon: Number(pos.coords.longitude),
          accuracy: Number(pos.coords.accuracy || 0),
          capturedAt: new Date(pos.timestamp || Date.now()).toISOString(),
        };
        if (!Number.isFinite(next.lat) || !Number.isFinite(next.lon)) return;
        setFix(next);
        setStatus("watching");
        const moved = !lastFix || distanceBetween(lastFix, next) > 100;
        if (moved && Date.now() - lastSentAt > 30000) {
          lastSentAt = Date.now();
          lastFix = next;
          sendFieldLocation(token, next)
            .then(() => setSentAt(next.capturedAt))
            .catch(() => undefined);
        }
      },
      (err) => {
        setStatus(err.code === 1 ? "denied" : "unavailable");
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 },
    );
    return () => { if (watchId !== null) navigator.geolocation.clearWatch(watchId); };
  }, [token]);

  const freshFix = (): Promise<GeoFix> => new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error("Location is not available on this phone")); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        lat: Number(pos.coords.latitude),
        lon: Number(pos.coords.longitude),
        accuracy: Number(pos.coords.accuracy || 0),
        capturedAt: new Date(pos.timestamp || Date.now()).toISOString(),
      }),
      (err) => {
        if (fix) resolve(fix);
        else reject(new Error(err.code === 1 ? "Allow location access to get the next best visit" : "Could not read your location"));
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 12000 },
    );
  });

  const loadNext = async () => {
    setBusy(true);
    setError(null);
    try {
      const current = await freshFix();
      setFix(current);
      setStatus("watching");
      sendFieldLocation(token, current).then(() => setSentAt(current.capturedAt)).catch(() => undefined);
      const out = await fetchNextVisit(token, current);
      setResult(out);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not calculate the next visit");
    } finally {
      setBusy(false);
    }
  };

  const statusTone = status === "watching" ? "teal" : status === "idle" ? "muted" : "warning";
  const statusText = status === "watching" ? "Location on" : status === "denied" ? "Location blocked" : status === "unavailable" ? "Location unavailable" : "Waiting";

  return (
    <Card className="form-card">
      <div className="form-card-head">
        <div>
          <p className="eyebrow">On-demand route</p>
          <h3>Next best visit</h3>
        </div>
        <Badge tone={statusTone}><LocateFixed size={11} /> {statusText}</Badge>
      </div>
      <p className="muted" style={{ marginBottom: 12 }}>
        Shares this phone&apos;s location while the app is open. Tap to rank the nearest remaining district stops by road time.
      </p>

      {sentAt && (
        <p className="muted" style={{ marginBottom: 10, fontSize: 11 }}>
          Last location shared {new Date(sentAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          {fix?.accuracy ? ` · ±${Math.round(fix.accuracy)} m` : ""}
        </p>
      )}

      {result && (
        <div className="posting-meta" style={{ marginTop: 0, marginBottom: 14, paddingTop: 12, borderTop: "1px solid rgba(16,24,40,0.08)", color: "var(--ink)" }}>
          <div style={{ gridColumn: "1 / -1" }}>
            <span><Navigation size={13} /> Best next stop</span>
            <strong>{result.best.district}</strong>
            <small>
              {kmLabel(result.best.distanceMeters)} · {timeLabel(result.best.durationSeconds)} from you
              {result.currentDistrict ? ` · leaving ${result.currentDistrict}` : ""}
            </small>
          </div>
          <div style={{ gridColumn: "1 / -1" }}>
            <a
              className="text-link"
              href={`https://www.google.com/maps/dir/?api=1&origin=${result.current.lat},${result.current.lon}&destination=${result.best.lat},${result.best.lon}&travelmode=driving`}
              target="_blank"
              rel="noreferrer"
            >
              <Navigation size={13} /> Open road navigation
            </a>
          </div>
          {result.next.length > 1 && (
            <div style={{ gridColumn: "1 / -1" }}>
              <span>Then</span>
              <small>{result.next.slice(1, 5).map((s) => s.district).join(" → ")}</small>
            </div>
          )}
          <div style={{ gridColumn: "1 / -1" }}>
            <small>{result.provider} · {result.ordered.length} stops ranked</small>
          </div>
        </div>
      )}

      {error && <Notice tone="error">{error}</Notice>}
      <Button className="btn-block" loading={busy} icon={<Navigation size={16} />} onClick={() => void loadNext()}>
        Next best visit
      </Button>
    </Card>
  );
}
