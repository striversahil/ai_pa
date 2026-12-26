"use client";

// RouteMap — the region's ordered district tour on an interactive map
// (Leaflet + OpenStreetMap, no keys, no billing). Stops follow the region's
// saved visiting order; the live phone marker shows the staffer's exact
// current district/area pin + accuracy circle. No road geometry is fetched.
import { useEffect, useMemo, useRef, useState } from "react";
import type { FieldStaffLocation } from "@/field-logger/types";
import { fmtIstTime } from "@/lib/format";
import { buildRouteStops } from "./route-stops";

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

function staffPlace(loc: FieldStaffLocation): string {
  return [loc.district || loc.city, loc.area, loc.state].filter(Boolean).join(" · ");
}

export default function RouteMap({ region, districts, staffLocations = [], focus = null }: {
  region: string;
  districts: string[];
  staffLocations?: FieldStaffLocation[];
  focus?: { lat: number; lon: number; zoom?: number } | null;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const [failed, setFailed] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const { stops, missing } = useMemo(() => buildRouteStops(region, districts), [districts, region]);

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
    };
  }, [region, stops]);

  useEffect(() => {
    const map = mapRef.current;
    const L = typeof window !== "undefined" ? (window as any).L : null;
    if (!mapReady || !map || !L) return;
    const group = L.layerGroup().addTo(map);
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
    };
  }, [staffLocations, mapReady]);

  useEffect(() => {
    if (!mapReady || !focus || !Number.isFinite(focus.lat) || !Number.isFinite(focus.lon)) return;
    try { mapRef.current?.setView([focus.lat, focus.lon], focus.zoom ?? 14, { animate: true }); } catch { /* map gone */ }
  }, [focus, mapReady]);

  return (
    <div className="space-y-2">
      <div ref={holder} className="z-0 h-72 w-full overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800" style={{ height: 288, width: "100%" }} />
      {failed && (
        <p className="text-[11px] text-amber-600 dark:text-amber-400">
          Map could not load — reload the page. The district sequence below is the same tour.
        </p>
      )}
      {missing.length > 0 && (
        <p className="text-[10px] text-zinc-500">Off the geo index: {missing.join(", ")}</p>
      )}
    </div>
  );
}
