"use client";

// RouteMap — the region's ordered district tour on an interactive map
// (Leaflet + OpenStreetMap, no keys, no billing). Stops follow the region's
// saved visiting order; the live phone marker shows the staffer's exact
// current district/area pin + accuracy circle. No road geometry is fetched.
import { useEffect, useMemo, useRef, useState } from "react";
import { resolveStop } from "@/field-logger/route-geo";
import type { FieldStaffLocation } from "@/field-logger/types";
import { fmtIstTime } from "@/lib/format";

export interface RouteStop {
  n: number;
  district: string;
  lat: number;
  lon: number;
  repeat: number[];
}

let leafletPromise: Promise<any> | null = null;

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

function normDistrict(raw: unknown): string {
  return String(raw ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function staffPlace(loc: FieldStaffLocation): string {
  return [loc.district || loc.city, loc.area, loc.state].filter(Boolean).join(" · ");
}

export default function RouteMap({ region, districts, staffLocations = [] }: {
  region: string; districts: string[]; staffLocations?: FieldStaffLocation[];
}) {
  const holder = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const staffLayerRef = useRef<any>(null);
  const [failed, setFailed] = useState(false);
  const [mapReady, setMapReady] = useState(false);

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

  const currentNames = useMemo(() => {
    const set = new Set<string>();
    for (const loc of staffLocations) {
      if (loc.district) set.add(normDistrict(loc.district));
      if (loc.city) set.add(normDistrict(loc.city));
    }
    return set;
  }, [staffLocations]);

  const currentIndex = useMemo(
    () => stops.findIndex((s) => currentNames.has(normDistrict(s.district))),
    [stops, currentNames],
  );
  const nextIndex = currentIndex >= 0
    ? (currentIndex + 1 < stops.length ? currentIndex + 1 : -1)
    : (stops.length > 1 ? 1 : -1);

  useEffect(() => {
    if (!region) return;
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
      staffLayerRef.current = null;
    };
  }, [region, stops]);

  useEffect(() => {
    const map = mapRef.current;
    const L = typeof window !== "undefined" ? (window as any).L : null;
    if (!mapReady || !map || !L) return;
    const group = L.layerGroup().addTo(map);
    staffLayerRef.current = group;
    for (const loc of staffLocations) {
      if (typeof loc.lat !== "number" || typeof loc.lon !== "number") continue;
      if (!Number.isFinite(loc.lat) || !Number.isFinite(loc.lon)) continue;
      if (loc.accuracy && loc.accuracy > 0) {
        L.circle([loc.lat, loc.lon], {
          radius: loc.accuracy, color: "#f59e0b", weight: 1, fillColor: "#f59e0b", fillOpacity: 0.12,
        }).addTo(group);
      }
      const marker = L.circleMarker([loc.lat, loc.lon], {
        radius: 8, color: "#b45309", fillColor: "#f59e0b", fillOpacity: 0.95, weight: 2,
      });
      const place = staffPlace(loc);
      const when = fmtIstTime(loc.updatedAt || loc.capturedAt);
      marker.bindTooltip(
        `Currently here · ${loc.name}${place ? ` · ${place}` : ""}` +
        `${loc.accuracy ? ` · ±${Math.round(loc.accuracy)}m` : ""}${when ? ` · ${when}` : ""}`,
      );
      marker.addTo(group);
    }
    return () => {
      try { map.removeLayer(group); } catch { /* map already gone */ }
      if (staffLayerRef.current === group) staffLayerRef.current = null;
    };
  }, [staffLocations, mapReady]);

  return (
    <div className="space-y-3">
      <div ref={holder} className="z-0 h-72 w-full overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800" style={{ height: 288, width: "100%" }} />
      {failed && (
        <p className="text-[11px] text-amber-600 dark:text-amber-400">
          Map could not load — reload the page. The stop order below is the same tour.
        </p>
      )}

      {staffLocations.length > 0 && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
          <div className="mb-2 flex items-center gap-2">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-amber-500/25" />
            <h3 className="text-[11px] font-extrabold uppercase tracking-wide text-amber-700 dark:text-amber-400">Current staff location</h3>
          </div>
          <ul className="space-y-2">
            {staffLocations.map((loc) => (
              <li key={loc.memberId} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11px]">
                <b className="text-zinc-800 dark:text-zinc-100">{loc.name}</b>
                <span className="text-zinc-600 dark:text-zinc-300">{staffPlace(loc) || "District detecting…"}</span>
                {typeof loc.lat === "number" && typeof loc.lon === "number" && (
                  <a
                    className="text-[10px] font-semibold text-indigo-600 underline decoration-dotted dark:text-indigo-400"
                    href={`https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lon}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {loc.lat.toFixed(4)}, {loc.lon.toFixed(4)}
                  </a>
                )}
                {loc.accuracy ? <span className="text-[10px] text-zinc-500">±{Math.round(loc.accuracy)}m</span> : null}
                {fmtIstTime(loc.updatedAt || loc.capturedAt) ? <span className="text-[10px] text-zinc-500">updated {fmtIstTime(loc.updatedAt || loc.capturedAt)}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
        <div className="flex items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/40">
          <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">District visit sequence</h3>
          <span className="rounded-full bg-zinc-500/10 px-2 py-0.5 text-[10px] font-bold text-zinc-600 dark:text-zinc-300">{stops.length} stops</span>
        </div>
        <ol className="max-h-80 divide-y divide-zinc-100 overflow-y-auto dark:divide-zinc-800">
          {stops.map((s, i) => {
            const isCurrent = currentNames.has(normDistrict(s.district));
            const isNext = i === nextIndex && !isCurrent;
            const tone = isCurrent
              ? "bg-emerald-500 text-white"
              : i === 0
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                : i === stops.length - 1
                  ? "bg-rose-500/10 text-rose-700 dark:text-rose-400"
                  : "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300";
            return (
              <li key={`${s.district}-${s.n}`} className={`flex items-center gap-3 px-3 py-2 ${isCurrent ? "bg-emerald-500/5" : ""}`}>
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold ${tone}`}>
                  {s.n}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-100">{s.district}</p>
                  {s.repeat.length > 1 && (
                    <p className="text-[10px] text-zinc-500">Also stop {s.repeat.slice(1).join(", ")}</p>
                  )}
                </div>
                {isCurrent && (
                  <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    You are here
                  </span>
                )}
                {isNext && (
                  <span className="shrink-0 rounded-full bg-indigo-500/10 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
                    Next
                  </span>
                )}
                {i === 0 && !isCurrent && !isNext && (
                  <span className="shrink-0 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    Start
                  </span>
                )}
                {i === stops.length - 1 && !isCurrent && !isNext && (
                  <span className="shrink-0 rounded-full bg-rose-500/10 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-rose-700 dark:text-rose-400">
                    End
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      {missing.length > 0 && (
        <p className="text-[10px] text-zinc-500">Off the geo index: {missing.join(", ")}</p>
      )}
    </div>
  );
}
