import { useEffect, useRef } from "react";
import { useLiveEvent, type LiveEvent } from "./useLiveData";

export type { LiveEvent } from "./useLiveData";

// All live consumers share the ONE socket + event bus in useLiveData. This
// module used to open a second WebSocket per hook, which duplicated sockets
// (and reconnect/ping timers) across dashboards. It now only adapts the old
// hook signature onto that shared bus.
export function useLiveEvents(onEvent: (event: LiveEvent) => void) {
  useLiveEvent(onEvent);
}

// Convenience wrapper: debounced refetch whenever a live event passes the
// predicate (e.g. automation slug or data type matches this dashboard).
export function useLiveRefresh(
  shouldRefresh: (event: LiveEvent) => boolean,
  refresh: () => void,
  delayMs = 2000,
) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fns = useRef({ shouldRefresh, refresh });
  fns.current = { shouldRefresh, refresh };

  useLiveEvents((event) => {
    if (!fns.current.shouldRefresh(event)) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => fns.current.refresh(), delayMs);
  });

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
}
