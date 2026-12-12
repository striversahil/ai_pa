"use client";

// useLocationOptions — one cached fetch per (country, state) pair so every
// picker (New client, new-account request, record drawer) shares the book's
// state/city vocabulary without a request per keystroke.
import { useEffect, useState } from "react";
import { getLocationOptions } from "./api";
import { EMPTY_LOCATION_OPTIONS, type LocationOptions } from "./locations";

const cache = new Map<string, LocationOptions>();

export function useLocationOptions(country: string, state: string): LocationOptions & { loading: boolean } {
  const key = country ? `${country}|${state}` : "";
  const [data, setData] = useState<LocationOptions>(() =>
    (key ? cache.get(key) : undefined) ?? EMPTY_LOCATION_OPTIONS,
  );
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!country) {
      setData(EMPTY_LOCATION_OPTIONS);
      setLoading(false);
      return;
    }
    const hit = cache.get(key);
    if (hit) {
      setData(hit);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    getLocationOptions(country, state)
      .then((next) => {
        cache.set(key, next);
        if (alive) setData(next);
      })
      .catch(() => {
        if (alive) setData(EMPTY_LOCATION_OPTIONS);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [country, state, key]);

  return { ...data, loading };
}
