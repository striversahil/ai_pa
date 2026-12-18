"use client";

// useLocationOptions — one cached fetch per (country, state) pair so every
// picker (New client, new-account request, record drawer) shares the book's
// state/city vocabulary without a request per keystroke.
import { useEffect, useState } from "react";
import { getLocationOptions, lookupPincode, type PincodeLocation } from "./api";
import { EMPTY_LOCATION_OPTIONS, type LocationOptions } from "./locations";

const cache = new Map<string, LocationOptions>();
const pincodeCache = new Map<string, PincodeLocation>();

/** Drop the client-side picker/lookup caches (after the geography map is replaced). */
export function clearLocationOptionCaches(): void {
  cache.clear();
  pincodeCache.clear();
}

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


/** Resolve a 6-digit pincode once → default state/city/region/coordinates.
 *  Cached per pincode so the New client and new-account forms share the lookup. */
export function usePincodeLookup(pincode: string): {
  pin: string; hit: PincodeLocation | null; loading: boolean; error: string | null;
} {
  const pin = String(pincode ?? "").replace(/\D/g, "").slice(0, 6);
  const [state, setState] = useState<{ pin: string; hit: PincodeLocation | null; loading: boolean; error: string | null }>({
    pin: "", hit: null, loading: false, error: null,
  });
  useEffect(() => {
    if (pin.length !== 6) {
      setState({ pin, hit: null, loading: false, error: null });
      return;
    }
    const cached = pincodeCache.get(pin);
    if (cached) {
      setState({ pin, hit: cached, loading: false, error: null });
      return;
    }
    let alive = true;
    setState({ pin, hit: null, loading: true, error: null });
    lookupPincode(pin)
      .then((hit) => {
        pincodeCache.set(pin, hit);
        if (alive) setState({ pin, hit, loading: false, error: null });
      })
      .catch((e: any) => {
        if (alive) setState({ pin, hit: null, loading: false, error: e?.message || "Pincode not found in the geography map" });
      });
    return () => { alive = false; };
  }, [pin]);
  return state;
}
