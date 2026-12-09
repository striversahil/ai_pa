import { useCallback, useEffect, useRef, useState } from "react";

export interface AsyncState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

export function useAsync<T>(
  loader: () => Promise<T>,
  deps: unknown[],
  onFailure?: (error: unknown) => boolean | void,
): AsyncState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    const current = ++seq.current;
    let alive = true;
    setLoading(true);
    loader()
      .then((value) => {
        if (!alive || current !== seq.current) return;
        setData(value);
        setError(null);
      })
      .catch((failure: unknown) => {
        if (!alive || current !== seq.current) return;
        const handled = onFailure?.(failure);
        if (handled) return;
        setError(failure instanceof Error ? failure.message : "Something went wrong.");
      })
      .finally(() => {
        if (alive && current === seq.current) setLoading(false);
      });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((value) => value + 1), []);
  return { data, loading, error, reload };
}
