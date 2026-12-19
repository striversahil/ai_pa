"use client";

// RouteMap — the field route on an interactive map (Leaflet + OpenStreetMap,
// no keys, no billing). Numbered markers follow the region's visiting order;
// the line is the OSRM road-following geometry, never a straight-line guess.
// Tiles/routing fail soft: the ordered stop list below still reads the tour.
import { useEffect, useMemo, useRef, useState } from "react";
import { resolveStop } from "@/field-logger/route-geo";
import { fetchFieldRouteGeometry, type FieldRouteGeometry } from "@/field-logger/api";
import type { FieldStaffLocation } from "@/field-logger/types";

export interface RouteStop {
  n: number;
  district: string;
  lat: number;
  lon: number;
  repeat: number[];
}

let leafletPromise: Promise<any> | null = null;

// Leaflet is vendored under /vendor/leaflet (same origin, stable URL) so the
// map never depends on a third-party CDN or a hashed lazy chunk after deploy.
function loadLeaflet(): Promise<any> {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  const w = window as any;
  if (w.L) return Promise.resolve(w.L);
  if (!leafletPromise) {
    leafletPromise = new Promise((resolve, reject) => {
      const cssId = "fos-leaflet-css";
      if (!document.getElementById(cssId)) {
        const css = document.createElement("link");
        css.id = cssId;
        css.rel = "stylesheet";
        css.href = "/vendor/leaflet/leaflet.css";
        document.head.appendChild(css);
      }
      const js = document.createElement("script");
      js.src = "/vendor/leaflet/leaflet.js";
      js.async = true;
      js.onload = () => {
        if ((window as any).L) resolve((window as any).L);
        else { leafletPromise = null; reject(new Error("leaflet failed to load")); }
      };
      js.onerror = () => { leafletPromise = null; reject(new Error("leaflet failed to load")); };
      document.head.appendChild(js);
    });
  }
  return leafletPromise;
}

function dot(n: number, tone: "hub" | "end" | "stop"): string {
  const bg = tone === "hub" ? "#059669" : tone === "end" ? "#dc2626" : "#4f46e5";
  return `<div style="background:${bg};color:#fff;border-radius:9999px;width:22px;height:22px;`
    + `display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;`
    + `border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)">${n}</div>`;
}

function fmtKm(meters: number): string {
  const km = Number(meters || 0) / 1000;
  return `${km >= 100 ? Math.round(km) : km.toFixed(1)} km`;
}

function roadDuration(seconds: number): string {
  const mins = Math.round(Number(seconds || 0) / 60);
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)} h ${mins % 60} min`;
}

export default function RouteMap({ region, districts, staffLocations = [] }: {
  region: string; districts: string[]; staffLocations?: FieldStaffLocation[];
}) {
  const holder = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const roadLayerRef = useRef<any>(null);
  const staffLayerRef = useRef<any>(null);
  const [failed, setFailed] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [route, setRoute] = useState<FieldRouteGeometry | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  const stops = useMemo<RouteStop[]>(() => {
    const first = new Map<string, RouteStop>();
    districts.forEach((name, i) => {
      const hit = resolveStop(name, region);
      if (!hit) return;
      const key = `${hit.district}|${hit.lat}|${hit.lon}`;
      const prev = first.get(key);
      if (prev) { prev.repeat.push(i + 1); return; }
      first.set(key, { n: i + 1, district: hit.district, lat: hit.lat, lon: hit.lon, repeat: [i + 1] });
    });
    return [...first.values()].sort((a, b) => a.n - b.n);
  }, [districts, region]);

  const missing = useMemo(
    () => districts.filter((d) => !resolveStop(d, region)).filter((d, i, a) => a.indexOf(d) === i),
    [districts, region],
  );

  const sequenceKey = useMemo(() => districts.join("|"), [districts]);

  useEffect(() => {
    if (!region) return;
    let alive = true;
    setRoute(null);
    setRouteError(null);
    setRouteLoading(true);
    fetchFieldRouteGeometry(region)
      .then((out) => { if (alive) setRoute(out); })
      .catch((e) => { if (alive) setRouteError(e instanceof Error ? e.message : "road routing failed"); })
      .finally(() => { if (alive) setRouteLoading(false); });
    return () => { alive = false; };
  }, [region, sequenceKey]);

  useEffect(() => {
    let alive = true;
    let map: any = null;
    let resizeObserver: ResizeObserver | null = null;
    let refreshSize: (() => void) | null = null;
    setFailed(false);
    const failTimer = window.setTimeout(() => { if (alive && !mapRef.current) setFailed(true); }, 12000);
    loadLeaflet().then((L) => {
      if (!alive || !holder.current) return;
      window.clearTimeout(failTimer);
      map = L.map(holder.current, { scrollWheelZoom: false }).setView([23.5, 80], 4);
      mapRef.current = map;
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18, attribution: "© OpenStreetMap contributors",
      }).addTo(map);
      if (map.scrollWheelZoom) {
        map.on("focus", () => map.scrollWheelZoom.enable());
        map.on("blur", () => map.scrollWheelZoom.disable());
      }
      const pts: Array<[number, number]> = [];
      stops.forEach((s, i) => {
        const tone = i === 0 ? "hub" : i === stops.length - 1 ? "end" : "stop";
        const label = i === 0 ? `HUB · ${s.district}` : `${s.n} · ${s.district}`;
        L.marker([s.lat, s.lon], { icon: L.divIcon({ html: dot(s.n, tone), className: "", iconSize: [22, 22], iconAnchor: [11, 11] }) })
          .addTo(map)
          .bindTooltip(`${label}${s.repeat.length > 1 ? ` (also stops ${s.repeat.slice(1).join(", ")})` : ""}`);
        pts.push([s.lat, s.lon]);
      });
      if (pts.length > 1) map.fitBounds(L.latLngBounds(pts).pad(0.12));
      else if (pts.length === 1) map.setView(pts[0], 8);
      refreshSize = () => { try { map?.invalidateSize(); } catch { /* map already gone */ } };
      window.requestAnimationFrame(refreshSize);
      window.addEventListener("resize", refreshSize);
      if (holder.current && typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(refreshSize);
        resizeObserver.observe(holder.current);
      }
      setMapReady(true);
    }).catch(() => { if (alive) { window.clearTimeout(failTimer); leafletPromise = null; setFailed(true); } });
    return () => {
      alive = false;
      window.clearTimeout(failTimer);
      resizeObserver?.disconnect();
      if (refreshSize) window.removeEventListener("resize", refreshSize);
      setMapReady(false);
      try { map?.remove(); } catch { /* already gone */ }
      mapRef.current = null;
      roadLayerRef.current = null;
    };
  }, [region, stops]);

  useEffect(() => {
    const map = mapRef.current;
    const L = typeof window !== "undefined" ? (window as any).L : null;
    if (!mapReady || !map || !L || !route) return;
    const coords = route.geometry?.coordinates ?? [];
    if (coords.length < 2) return;
    const latlngs: Array<[number, number]> = coords.map(([lon, lat]) => [lat, lon]);
    const layer = L.polyline(latlngs, { color: "#2563eb", weight: 4, opacity: 0.8 }).addTo(map);
    roadLayerRef.current = layer;
    try { map.fitBounds(L.latLngBounds(latlngs).pad(0.08)); } catch { /* keep stop bounds */ }
    return () => {
      try { map.removeLayer(layer); } catch { /* map already gone */ }
      if (roadLayerRef.current === layer) roadLayerRef.current = null;
    };
  }, [route, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    const L = typeof window !== "undefined" ? (window as any).L : null;
    if (!mapReady || !map || !L) return;
    const group = L.layerGroup().addTo(map);
    staffLayerRef.current = group;
    for (const loc of staffLocations) {
      if (typeof loc.lat !== "number" || typeof loc.lon !== "number") continue;
      if (!Number.isFinite(loc.lat) || !Number.isFinite(loc.lon)) continue;
      const marker = L.circleMarker([loc.lat, loc.lon], {
        radius: 8, color: "#b45309", fillColor: "#f59e0b", fillOpacity: 0.95, weight: 2,
      });
      marker.bindTooltip(
        `${loc.name} · live${loc.city ? ` · ${loc.city}` : ""}` +
        `${loc.accuracy ? ` · ±${Math.round(loc.accuracy)}m` : ""}`,
      );
      marker.addTo(group);
    }
    return () => {
      try { map.removeLayer(group); } catch { /* map already gone */ }
      if (staffLayerRef.current === group) staffLayerRef.current = null;
    };
  }, [staffLocations, mapReady]);

  return (
    <div className="space-y-2">
      <div ref={holder} className="z-0 h-72 w-full overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800" style={{ height: 288, width: "100%" }} />
      {failed && (
        <p className="text-[11px] text-amber-600 dark:text-amber-400">
          Map could not load — reload the page. The stop order below is the same tour.
        </p>
      )}
      {staffLocations.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-zinc-500">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-amber-500/25" />
          <span className="font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">Live staff</span>
          {staffLocations.map((loc) => (
            <span key={loc.memberId} className="rounded-full border border-amber-500/20 bg-amber-500/5 px-2 py-0.5 font-semibold text-zinc-700 dark:text-zinc-300">
              {loc.name}{loc.city ? ` · ${loc.city}` : ""}
              {loc.updatedAt ? ` · ${new Date(loc.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}
            </span>
          ))}
        </div>
      )}
      {routeLoading && <p className="text-[11px] text-zinc-500">Loading road route…</p>}
      {routeError && (
        <p className="text-[11px] text-amber-600 dark:text-amber-400">
          Road route unavailable — {routeError}. Stops are shown without a straight-line connector.
        </p>
      )}
      {route && (
        <div className="space-y-1.5 rounded-xl border border-blue-500/25 bg-blue-500/5 px-2.5 py-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-bold text-blue-700 dark:text-blue-300">
              <span className="inline-block h-1 w-6 rounded-full bg-blue-600" />
              Road route
            </span>
            <span className="text-zinc-500">{route.provider}</span>
            <span className="font-semibold text-zinc-700 dark:text-zinc-200">{fmtKm(route.distanceMeters)}</span>
            <span className="text-zinc-500">{roadDuration(route.durationSeconds)}</span>
            <span className="text-zinc-400">· {route.legs.length} road legs</span>
          </div>
          {route.roadLegend.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-[10px] font-extrabold uppercase tracking-wide text-zinc-500">Road legend</span>
              {route.roadLegend.map((r) => (
                <span key={r.road} title={`${fmtKm(r.distanceMeters)} · ${roadDuration(r.durationSeconds)}`}
                  className="rounded-full border border-blue-500/20 bg-white px-2 py-0.5 text-[10px] font-semibold text-zinc-700 dark:bg-zinc-950 dark:text-zinc-300">
                  {r.road} · {fmtKm(r.distanceMeters)}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      <ol className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
        {stops.map((s, i) => (
          <li
            key={`${s.district}-${s.n}`}
            title={s.repeat.length > 1 ? `Also stop ${s.repeat.slice(1).join(", ")}` : undefined}
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${
              i === 0
                ? "bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-400"
                : i === stops.length - 1
                  ? "bg-rose-500/10 text-rose-700 ring-rose-500/30 dark:text-rose-400"
                  : "bg-indigo-500/10 text-indigo-700 ring-indigo-500/30 dark:text-indigo-300"
            }`}
          >
            {s.n} · {s.district}
          </li>
        ))}
      </ol>
      {missing.length > 0 && (
        <p className="text-[10px] text-zinc-500">Off the geo index: {missing.join(", ")}</p>
      )}
    </div>
  );
}
