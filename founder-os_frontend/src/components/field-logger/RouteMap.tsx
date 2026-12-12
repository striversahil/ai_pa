"use client";

// RouteMap — the field route on an interactive map (Leaflet + OpenStreetMap,
// no keys, no billing). Numbered markers follow the region's visiting order;
// the first stop is the hub (green) and the last stop closes the tour (red).
// Tiles fail soft: when the CDN or tiles are unreachable the ordered stop
// list below still reads the whole tour.
import { useEffect, useMemo, useRef, useState } from "react";
import { resolveStop } from "@/field-logger/route-geo";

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
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
      document.head.appendChild(css);
      const js = document.createElement("script");
      js.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
      js.onload = () => (window as any).L ? resolve((window as any).L) : reject(new Error("leaflet failed to load"));
      js.onerror = () => reject(new Error("leaflet failed to load"));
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

export default function RouteMap({ region, districts }: { region: string; districts: string[] }) {
  const holder = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const [failed, setFailed] = useState(false);

  const stops = useMemo<RouteStop[]>(() => {
    const first = new Map<string, RouteStop>();
    districts.forEach((name, i) => {
      const hit = resolveStop(name);
      if (!hit) return;
      const key = hit.district;
      const prev = first.get(key);
      if (prev) { prev.repeat.push(i + 1); return; }
      first.set(key, { n: i + 1, district: hit.district, lat: hit.lat, lon: hit.lon, repeat: [i + 1] });
    });
    return [...first.values()].sort((a, b) => a.n - b.n);
  }, [districts]);

  const missing = useMemo(
    () => districts.filter((d) => !resolveStop(d)).filter((d, i, a) => a.indexOf(d) === i),
    [districts],
  );

  useEffect(() => {
    let alive = true;
    let map: any = null;
    loadLeaflet().then((L) => {
      if (!alive || !holder.current) return;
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
      if (pts.length > 1) {
        L.polyline(pts, { color: "#4f46e5", weight: 2, opacity: 0.6 }).addTo(map);
        map.fitBounds(L.latLngBounds(pts).pad(0.12));
      } else if (pts.length === 1) {
        map.setView(pts[0], 8);
      }
    }).catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      try { map?.remove(); } catch { /* already gone */ }
      mapRef.current = null;
    };
  }, [region, stops]);

  return (
    <div className="space-y-2">
      <div ref={holder} className="z-0 h-72 w-full overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800" />
      {failed && (
        <p className="text-[11px] text-amber-600 dark:text-amber-400">
          Map tiles could not load — the stop order below is the same tour.
        </p>
      )}
      <ol className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
        {stops.map((s, i) => (
          <li
            key={s.district}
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
