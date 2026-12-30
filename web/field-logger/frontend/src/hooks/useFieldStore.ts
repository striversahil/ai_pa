// useFieldStore — offline-first phone state + ordered sync queue.
//
// Every write happens locally first (IndexedDB), then syncs as
// check-in → visit → check-out. Server endpoints are idempotent, so retries
// after a dropped connection never duplicate a session or a visit.
import { useCallback, useEffect, useRef, useState } from "react";
import type { FieldStoredDevice } from "../lib/storage";
import {
  checkInVisit, checkOutVisit, submitVisit, cancelVisitSession, fetchBootstrap, fetchDistrictClients,
  sendFieldLocation, ApiError,
} from "../lib/api";
import type { ClientChoice, FieldLocation, FieldMe, SchemaSection, VisitPayload, VisitSession } from "../lib/types";
import {
  clearState, enqueue, newId, readQueue, readState, removeQueueItem, removeSessionItems,
  updateQueueItem, writeState, type LocalSession, type OfflineState, type QueueItem,
  type VisitFormState,
} from "../lib/offline";
import { detectLocalDistrict, type GeoFix } from "../lib/geo";

function localToday(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function defaultForm(day: string, clientType = ""): VisitFormState {
  return { day, clientType, keyContact: "", designation: "", phone: "", extra: {}, remarks: "" };
}

function isPending(session: LocalSession | null | undefined): boolean {
  if (!session) return false;
  return session.syncState === "pending" || session.visitSync === "pending"
    || session.checkoutSync === "pending";
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : "Request failed";
}

export interface FieldStore {
  ready: boolean;
  me: FieldMe | null;
  clients: ClientChoice[];
  clientsByDistrict: Record<string, ClientChoice[]>;
  location: FieldLocation | null;
  schemas: Record<string, SchemaSection[]>;
  session: LocalSession | null;
  history: VisitSession[];
  form: VisitFormState | null;
  queue: QueueItem[];
  online: boolean;
  syncing: boolean;
  syncError: string | null;
  authBlocked: boolean;
  lastSyncAt: string | null;
  refreshBootstrap: () => Promise<void>;
  loadDistrictClients: (district: string) => Promise<void>;
  updateLocation: (fix: GeoFix) => Promise<void>;
  saveForm: (form: VisitFormState) => void;
  checkIn: (input: { clientId?: string; clientName: string; clientType?: string; unitId?: string; unitName?: string; fix: GeoFix }) => Promise<void>;
  submitVisitForm: (input: Omit<VisitPayload, "visitId" | "sessionId" | "millName">) => Promise<void>;
  checkOut: (fix: GeoFix | null) => Promise<void>;
  cancelSession: () => Promise<void>;
  startNextVisit: () => void;
  retrySync: () => Promise<void>;
  revertVisit: (sessionId: string) => Promise<void>;
  clearLocal: () => Promise<void>;
}

export function useFieldStore(device: FieldStoredDevice | null): FieldStore {
  const deviceRef = useRef(device);
  deviceRef.current = device;
  const stateRef = useRef<OfflineState | null>(null);
  const queueRef = useRef<QueueItem[]>([]);
  const syncingRef = useRef(false);
  const [state, setState] = useState<OfflineState | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [ready, setReady] = useState(false);
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [authBlocked, setAuthBlocked] = useState(false);

  const commit = useCallback((patch: (prev: OfflineState) => OfflineState) => {
    const base = stateRef.current;
    if (!base) return base;
    const next = patch(base);
    stateRef.current = next;
    setState(next);
    void writeState(next);
    return next;
  }, []);

  const setQueueBoth = useCallback((items: QueueItem[]) => {
    queueRef.current = items;
    setQueue(items);
  }, []);

  const patchSession = useCallback((sessionId: string, patch: Partial<LocalSession>) => {
    commit((prev) => {
      if (!prev.session || prev.session.id !== sessionId) return prev;
      return { ...prev, session: { ...prev.session, ...patch } };
    });
  }, [commit]);

  const applyBootstrap = useCallback((out: Awaited<ReturnType<typeof fetchBootstrap>>) => {
    const local = stateRef.current;
    if (!local) return;
    const current = local.session;
    const serverActive = out.active as LocalSession | null;
    let session: LocalSession | null = current ?? null;
    if (current && isPending(current)) {
      // Local queued writes win until they sync; adopt server fields when same id.
      session = serverActive && serverActive.id === current.id
        ? { ...serverActive, ...current, checkinReceivedAt: serverActive.checkinReceivedAt || current.checkinReceivedAt }
        : current;
    } else if (serverActive && (!current || current.id !== serverActive.id)) {
      session = { ...(serverActive as LocalSession), syncState: "synced" };
    } else if (!serverActive && current?.status === "active") {
      session = null;
    }
    commit((prev) => ({
      ...prev,
      me: { ...out.me, today: localToday() },
      clients: out.clients ?? [],
      ...(out.location ? { location: out.location } : {}),
      schemas: out.schemas ?? {},
      history: out.sessions ?? [],
      session,
      ...(session && local.formSessionId !== session.id && session.status === "active"
        ? { form: defaultForm(localToday(), session.clientType), formSessionId: session.id }
        : {}),
      bootstrapAt: out.generatedAt,
      lastSyncAt: prev.lastSyncAt,
    }));
  }, [commit]);

  const loadDistrictClients = useCallback(async (district: string) => {
    const dev = deviceRef.current;
    const name = String(district ?? "").trim();
    if (!dev?.token || !name) return;
    const current = stateRef.current;
    if (current?.clientsByDistrict?.[name]) return;
    try {
      const out = await fetchDistrictClients(dev.token, name);
      commit((prev) => ({
        ...prev,
        clientsByDistrict: { ...(prev.clientsByDistrict ?? {}), [out.district || name]: out.clients ?? [] },
      }));
    } catch { /* offline keeps the cached districts */ }
  }, [commit]);

  const updateLocation = useCallback(async (fix: GeoFix) => {
    const prev = stateRef.current;
    if (!prev) return;
    const local = detectLocalDistrict(prev.me?.districts ?? [], fix.lat, fix.lon);
    const now = new Date().toISOString();
    const loc: FieldLocation = {
      memberId: prev.me?.member.id ?? "", lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy,
      capturedAt: fix.capturedAt, updatedAt: now, deviceId: prev.me?.device.id ?? "",
      district: local?.district ?? "",
      region: local?.region ?? "",
      state: local?.state ?? "",
      area: local?.district && prev.location?.district === local.district ? (prev.location?.area ?? "") : "",
    };
    commit((cur) => ({ ...cur, location: loc }));
    if (local?.district) void loadDistrictClients(local.district);
    const dev = deviceRef.current;
    if (dev?.token) {
      try {
        const out = await sendFieldLocation(dev.token, {
          lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy, capturedAt: fix.capturedAt,
        });
        if (out.location) {
          commit((cur) => ({ ...cur, location: out.location }));
          if (out.location.district) void loadDistrictClients(out.location.district);
        }
      } catch { /* offline keeps local detection */ }
    }
  }, [commit, loadDistrictClients]);

  const syncNow = useCallback(async () => {
    const dev = deviceRef.current;
    if (!dev?.token || syncingRef.current) return;
    let items = await readQueue();
    if (!items.length) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    syncingRef.current = true;
    setSyncing(true);
    let failure: string | null = null;
    for (const item of items) {
      if (item.error) { failure = item.error; break; }
      try {
        if (item.kind === "checkin") {
          const out = await checkInVisit(dev.token, item.payload as any);
          // Merge only server-owned receipt fields: local visit/checkout queued
          // behind this check-in must not be overwritten by the empty server row.
          patchSession(item.sessionId, {
            syncState: "synced",
            checkinReceivedAt: out.session.checkinReceivedAt,
            region: out.session.region || undefined,
            city: out.session.city || undefined,
          } as Partial<LocalSession>);
        } else if (item.kind === "visit") {
          await submitVisit(dev.token, item.payload as any);
          patchSession(item.sessionId, { visitSync: "synced", visitFiledAt: new Date().toISOString() });
        } else if (item.kind === "checkout") {
          const out = await checkOutVisit(dev.token, item.payload as any);
          patchSession(item.sessionId, {
            checkoutSync: "synced",
            checkoutReceivedAt: out.session.checkoutReceivedAt,
            checkoutLat: out.session.checkoutLat,
            checkoutLon: out.session.checkoutLon,
            checkoutAccuracy: out.session.checkoutAccuracy,
            status: "completed",
          });
        } else if (item.kind === "cancel") {
          await cancelVisitSession(dev.token, item.sessionId);
        }
        if (item.seq !== undefined) await removeQueueItem(item.seq);
        items = items.filter((row) => row.seq !== item.seq);
        setQueueBoth(items);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          setAuthBlocked(true);
          failure = e.message;
          break;
        }
        if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
          const failed = { ...item, error: e.message };
          await updateQueueItem(failed).catch(() => undefined);
          items = items.map((row) => (row.seq === item.seq ? failed : row));
          setQueueBoth(items);
          failure = e.message;
          break;
        }
        // Network / 5xx: leave queued and retry on the next trigger.
        failure = messageOf(e);
        break;
      }
    }
    syncingRef.current = false;
    setSyncing(false);
    if (failure) setSyncError(failure);
    else {
      setSyncError(null);
      commit((prev) => ({ ...prev, lastSyncAt: new Date().toISOString() }));
    }
  }, [commit, patchSession, setQueueBoth]);

  const syncRef = useRef(syncNow);
  syncRef.current = syncNow;

  const refreshBootstrap = useCallback(async () => {
    const dev = deviceRef.current;
    if (!dev?.token) return;
    try {
      const out = await fetchBootstrap(dev.token);
      applyBootstrap(out);
      if (out.location?.district) void loadDistrictClients(out.location.district);
      setAuthBlocked(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setAuthBlocked(true);
      throw e;
    }
  }, [applyBootstrap, loadDistrictClients]);

  // Initial load: cached state first, then network bootstrap if available.
  useEffect(() => {
    let alive = true;
    const dev = device;
    setReady(false);
    setSyncError(null);
    setAuthBlocked(false);
    if (!dev) {
      stateRef.current = null; setState(null); setQueueBoth([]); setReady(true);
      return;
    }
    (async () => {
      const local = (await readState(dev.deviceId)) ?? { version: 1 as const, deviceId: dev.deviceId };
      const q = await readQueue();
      if (!alive) return;
      stateRef.current = local;
      setState(local);
      setQueueBoth(q);
      try {
        const out = await fetchBootstrap(dev.token);
        if (!alive) return;
        applyBootstrap(out);
        if (out.location?.district) void loadDistrictClients(out.location.district);
        setAuthBlocked(false);
      } catch (e) {
        if (alive && e instanceof ApiError && e.status === 401) setAuthBlocked(true);
      }
      if (alive) setReady(true);
      if (q.length) void syncRef.current();
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device?.deviceId, device?.token]);

  // Reconnect / foreground triggers.
  useEffect(() => {
    const onOnline = () => { setOnline(true); void syncRef.current(); };
    const onOffline = () => setOnline(false);
    const onVisible = () => { if (document.visibilityState === "visible") { setOnline(navigator.onLine); void syncRef.current(); } };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    if (!queue.length) return;
    const timer = window.setInterval(() => { void syncRef.current(); }, 20000);
    return () => window.clearInterval(timer);
  }, [queue.length]);

  const queueAfter = useCallback(async (item: Omit<QueueItem, "seq">) => {
    await enqueue(item);
    setQueueBoth(await readQueue());
    void syncRef.current();
  }, [setQueueBoth]);

  const saveForm = useCallback((form: VisitFormState) => {
    const sid = stateRef.current?.session?.id ?? "";
    commit((prev) => ({ ...prev, form, formSessionId: sid }));
  }, [commit]);

  const checkIn: FieldStore["checkIn"] = useCallback(async ({ clientId, clientName, clientType, unitId, unitName, fix }) => {
    const prev = stateRef.current;
    if (!prev || prev.session?.status === "active") throw new Error("You are already checked in");
    const id = newId();
    const now = new Date().toISOString();
    const posting = prev.me?.posting;
    const session: LocalSession = {
      id, memberId: prev.me?.member.id ?? "", deviceId: prev.me?.device.id ?? "",
      region: prev.location?.region ?? posting?.region ?? "", city: prev.location?.district ?? posting?.city ?? "",
      clientId: clientId ?? "", clientName, clientType: clientType ?? "",
      unitId: unitId ?? "", unitName: unitName ?? "",
      status: "active", checkinAt: fix.capturedAt || now, checkinReceivedAt: "",
      checkinLat: fix.lat, checkinLon: fix.lon, checkinAccuracy: fix.accuracy,
      checkoutAt: "", checkoutReceivedAt: "", checkoutLat: null, checkoutLon: null,
      checkoutAccuracy: null, checkoutGps: "", visitId: "", visitFiledAt: "",
      createdAt: now, updatedAt: now, syncState: "pending",
    };
    commit((cur) => ({
      ...cur,
      session,
      form: defaultForm(localToday(), clientType ?? ""),
      formSessionId: id,
    }));
    await queueAfter({
      id: newId(), kind: "checkin", sessionId: id, createdAt: now,
      payload: {
        sessionId: id, clientId: clientId ?? "", clientName, clientType: clientType ?? "",
        unitId: unitId ?? "", unitName: unitName ?? "",
        lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy, capturedAt: fix.capturedAt || now,
      },
    });
  }, [commit, queueAfter]);

  const submitVisitForm: FieldStore["submitVisitForm"] = useCallback(async (input) => {
    const session = stateRef.current?.session;
    if (!session || session.status !== "active") throw new Error("Check in at the client first");
    if (session.visitId) throw new Error("The visit is already filed for this check-in");
    const visitId = newId();
    const now = new Date().toISOString();
    const payload: VisitPayload = {
      ...input, visitId, sessionId: session.id, millName: session.clientName,
    };
    commit((cur) => ({
      ...cur,
      session: cur.session ? {
        ...cur.session, visitId, visitFiledAt: now, visitSync: "pending", clientType: input.clientType,
      } : cur.session,
    }));
    await queueAfter({ id: newId(), kind: "visit", sessionId: session.id, createdAt: now, payload: payload as unknown as Record<string, unknown> });
  }, [commit, queueAfter]);

  const checkOut: FieldStore["checkOut"] = useCallback(async (fix) => {
    const session = stateRef.current?.session;
    if (!session || session.status !== "active") throw new Error("No active check-in");
    if (!session.visitId) throw new Error("File the visit before checking out");
    const now = new Date().toISOString();
    const capturedAt = fix?.capturedAt || now;
    const gps = fix ? "ok" : "unavailable";
    commit((cur) => ({
      ...cur,
      session: cur.session ? {
        ...cur.session, status: "completed", checkoutAt: capturedAt,
        checkoutLat: fix?.lat ?? null, checkoutLon: fix?.lon ?? null,
        checkoutAccuracy: fix?.accuracy ?? null, checkoutGps: gps, checkoutSync: "pending",
      } : cur.session,
    }));
    await queueAfter({
      id: newId(), kind: "checkout", sessionId: session.id, createdAt: now,
      payload: {
        sessionId: session.id, capturedAt, gps,
        ...(fix ? { lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy } : {}),
      },
    });
  }, [commit, queueAfter]);

  const cancelSession: FieldStore["cancelSession"] = useCallback(async () => {
    const session = stateRef.current?.session;
    if (!session || session.status !== "active") return;
    if (session.visitId) throw new Error("A visit is already filed — check out instead");
    commit((cur) => ({ ...cur, session: null, form: null, formSessionId: "" }));
    await queueAfter({ id: newId(), kind: "cancel", sessionId: session.id, createdAt: new Date().toISOString(), payload: {} });
  }, [commit, queueAfter]);

  const startNextVisit = useCallback(() => {
    commit((cur) => ({ ...cur, session: null, form: null, formSessionId: "" }));
  }, [commit]);

  const retrySync = useCallback(async () => {
    const items = await readQueue();
    for (const item of items) {
      if (item.error) await updateQueueItem({ ...item, error: undefined }).catch(() => undefined);
    }
    setQueueBoth(await readQueue());
    setSyncError(null);
    await syncRef.current();
  }, [setQueueBoth]);

  const revertVisit = useCallback(async (sessionId: string) => {
    await removeSessionItems(sessionId, ["visit", "checkout"]);
    setQueueBoth(await readQueue());
    commit((cur) => {
      if (!cur.session || cur.session.id !== sessionId) return cur;
      return {
        ...cur,
        session: {
          ...cur.session, visitId: "", visitFiledAt: "", visitSync: undefined,
          status: "active", checkoutAt: "", checkoutReceivedAt: "", checkoutLat: null,
          checkoutLon: null, checkoutAccuracy: null, checkoutGps: "", checkoutSync: undefined,
        },
      };
    });
    setSyncError(null);
  }, [commit, setQueueBoth]);

  const clearLocal = useCallback(async () => {
    if (deviceRef.current) await clearState(deviceRef.current.deviceId);
    stateRef.current = null;
    setState(null);
    setQueueBoth([]);
  }, [setQueueBoth]);

  const me: FieldMe | null = state?.me ?? null;
  return {
    ready, me, clients: state?.clients ?? [],
    clientsByDistrict: state?.clientsByDistrict ?? {},
    location: state?.location ?? null,
    schemas: state?.schemas ?? {},
    session: state?.session ?? null, history: state?.history ?? [],
    form: state?.form ?? null, queue, online, syncing, syncError, authBlocked,
    lastSyncAt: state?.lastSyncAt ?? null,
    refreshBootstrap, loadDistrictClients, updateLocation, saveForm, checkIn, submitVisitForm,
    checkOut, cancelSession, startNextVisit, retrySync, revertVisit, clearLocal,
  };
}
