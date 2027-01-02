// useFieldStore — offline-first phone state + ordered sync queue.
//
// Every write happens locally first (IndexedDB), then syncs as
// check-in → visit → check-out / visit-update → attachments. Server endpoints
// are idempotent, so retries after a dropped connection never duplicate a
// session, a visit or a queued file. Attachment bytes live in their own
// IndexedDB blob store, never inside the JSON queue.
import { useCallback, useEffect, useRef, useState } from "react";
import type { FieldStoredDevice } from "../lib/storage";
import {
  checkInVisit, checkOutVisit, submitVisit, updateVisit, cancelVisitSession,
  fetchBootstrap, fetchStateClients, fetchLegacyDistrictClients, sendFieldLocation, uploadVisitAttachment,
  deleteVisitAttachment, ApiError,
} from "../lib/api";
import type {
  ClientChoice, FieldLocation, FieldMe, PhoneVisit, SchemaSection, VisitPayload, VisitSession,
} from "../lib/types";
import {
  clearState, deleteBlob, enqueue, formFromVisit, newId, readBlob, readQueue,
  readState, removeQueueItem, removeSessionItems, saveBlob, updateQueueItem, writeState,
  type LocalAttachment, type LocalSession, type LocalVisit, type OfflineState,
  type QueueItem, type VisitFormContact, type VisitFormState,
} from "../lib/offline";
import { contactsFromClient, formContactsToPayload, validateContacts } from "../lib/contacts";
import { validateRequirementFollowUp } from "../lib/validation";
import { detectLocalDistrict, type GeoFix } from "../lib/geo";

function localToday(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function defaultForm(day: string, clientType = "", contacts?: VisitFormContact[]): VisitFormState {
  return {
    day, clientType, keyContact: "", designation: "", phone: "", email: "",
    extra: {}, remarks: "", requirement: "", hasRequirement: false, nextFollowUpAt: "",
    contacts: contacts && contacts.length ? contacts : [{ name: "", designation: "", phone: "", email: "", primary: true }],
  };
}

function formMapped(form: VisitFormState, primary: VisitFormContact | undefined, visitId: string, region = ""): Record<string, string> {
  return {
    day: form.day, region, keyContact: primary?.name || form.keyContact || "",
    designation: primary?.designation || form.designation || "",
    phone: primary?.phone || form.phone || "", email: primary?.email || form.email || "",
    requirement: form.requirement ?? "", nextFollowUpAt: form.nextFollowUpAt ?? "",
    remarks: form.remarks || "",
  };
}

function isPending(session: LocalSession | null | undefined): boolean {
  if (!session) return false;
  return session.syncState === "pending" || session.visitSync === "pending"
    || session.checkoutSync === "pending";
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : "Request failed";
}

/** Active state: manual override wins, else the detected state, else seat. */
function resolvedStateOf(base: OfflineState): string {
  const override = String(base.stateOverride ?? "").trim();
  if (override) return override;
  const locationState = String(base.location?.state ?? "").trim();
  if (locationState) return locationState;
  const active = String(base.activeState ?? "").trim();
  if (active) return active;
  const city = String(base.me?.posting?.city ?? "").trim().toLowerCase();
  const hit = (base.me?.districts ?? []).find((d) => d.district.toLowerCase() === city);
  return hit?.state ?? "";
}

export type VisitSubmitInput = Omit<VisitPayload, "visitId" | "sessionId" | "millName" | "contacts"> & {
  contacts: VisitFormContact[];
};

export interface FieldStore {
  ready: boolean;
  me: FieldMe | null;
  clients: ClientChoice[];
  clientsByDistrict: Record<string, ClientChoice[]>;
  clientsByState: Record<string, ClientChoice[]>;
  activeState: string;
  stateOverride: string;
  location: FieldLocation | null;
  schemas: Record<string, SchemaSection[]>;
  session: LocalSession | null;
  history: VisitSession[];
  form: VisitFormState | null;
  visits: Record<string, LocalVisit>;
  attachments: LocalAttachment[];
  queue: QueueItem[];
  online: boolean;
  syncing: boolean;
  syncError: string | null;
  authBlocked: boolean;
  lastSyncAt: string | null;
  refreshBootstrap: () => Promise<void>;
  loadStateClients: (state: string) => Promise<void>;
  updateLocation: (fix: GeoFix) => Promise<void>;
  setActiveState: (state: string) => void;
  saveForm: (form: VisitFormState) => void;
  editSession: (sessionId: string) => void;
  checkIn: (input: { clientId?: string; clientName: string; clientType?: string; unitId?: string; unitName?: string; fix?: GeoFix | null; capturedAt?: string }) => Promise<void>;
  submitVisitForm: (input: VisitSubmitInput) => Promise<void>;
  addAttachment: (sessionId: string, file: File, kind: "photo" | "card" | "file") => Promise<void>;
  removeAttachment: (localId: string) => Promise<void>;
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

  const patchVisit = useCallback((visitId: string, patch: Partial<LocalVisit>) => {
    commit((prev) => {
      const current = prev.visits?.[visitId];
      if (!current) return prev;
      return { ...prev, visits: { ...(prev.visits ?? {}), [visitId]: { ...current, ...patch } } };
    });
  }, [commit]);

  const patchAttachment = useCallback((localId: string, patch: Partial<LocalAttachment>) => {
    commit((prev) => ({
      ...prev,
      attachments: (prev.attachments ?? []).map((row) => (row.localId === localId ? { ...row, ...patch } : row)),
    }));
  }, [commit]);

  const contactsForClient = useCallback((base: OfflineState, session: LocalSession): VisitFormContact[] => {
    const all = [...(base.clients ?? []), ...Object.values(base.clientsByDistrict ?? {}).flat(), ...Object.values(base.clientsByState ?? {}).flat()];
    const hit = session.clientId ? all.find((row) => row.id === session.clientId) : undefined;
    return contactsFromClient(hit?.contacts);
  }, []);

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
    const sessionByVisitId = new Map<string, string>();
    for (const row of out.sessions ?? []) if (row.visitId) sessionByVisitId.set(row.visitId, row.id);
    const pendingQueued = new Set(
      queueRef.current
        .filter((item) => item.kind === "visit" || item.kind === "visit-update")
        .map((item) => String(item.visitId || item.payload?.visitId || "")),
    );
    const localVisits = local.visits ?? {};
    const visits: Record<string, LocalVisit> = { ...localVisits };
    for (const visit of out.visits ?? []) {
      const existing = localVisits[visit.visitId];
      if (existing && (existing.synced === false || existing.status === "pending_sync" || pendingQueued.has(visit.visitId))) {
        continue;
      }
      visits[visit.visitId] = {
        ...visit,
        sessionId: sessionByVisitId.get(visit.visitId) ?? existing?.sessionId ?? "",
        synced: true,
      };
    }
    const visitForms = { ...(local.visitForms ?? {}) };
    for (const [visitId, visit] of Object.entries(visits)) {
      if (!visit.sessionId) continue;
      if (pendingQueued.has(visitId) || visitForms[visit.sessionId]) continue;
      const schemaKeys = (local.schemas?.[visit.clientType] ?? []).flatMap((section) => section.fields.map((f) => f.key));
      visitForms[visit.sessionId] = formFromVisit(visit, schemaKeys);
    }
    const serverAttachments: LocalAttachment[] = (out.attachments ?? []).map((att) => ({
      localId: att.id, sessionId: att.sessionId, visitId: att.visitId, serverId: att.id,
      name: att.name, mime: att.mime, bytes: att.bytes,
      kind: (att.kind === "photo" || att.kind === "card" ? att.kind : "file"),
      status: "synced", createdAt: att.createdAt,
    }));
    const localAttachments = local.attachments ?? [];
    const attachments = [...localAttachments];
    for (const att of serverAttachments) {
      if (!attachments.some((row) => row.serverId === att.serverId || row.localId === att.localId)) attachments.push(att);
    }
    const form = session && local.formSessionId !== session.id
      ? (visitForms[session.id] ?? defaultForm(localToday(), session.clientType, contactsForClient(local, session)))
      : local.form;
    const serverPending = out.pendingVisits
      ?? (out.sessions ?? []).filter((row) => row.status === "completed" && !row.visitId);
    const pendingById = new Map(serverPending.map((row) => [row.id, row as LocalSession]));
    for (const row of local.history ?? []) {
      if (row.status !== "completed" || row.visitId) continue;
      const localRow = row as LocalSession;
      if (!pendingById.has(row.id) || localRow.checkoutSync === "pending" || localRow.syncState === "pending") {
        pendingById.set(row.id, localRow);
      }
    }
    const history = [...pendingById.values()].sort((a, b) =>
      String(b.createdAt || b.checkinAt || "").localeCompare(String(a.createdAt || a.checkinAt || "")));
    const postingCity = String(out.me.posting?.city ?? "").trim().toLowerCase();
    const postingState = (out.me.districts ?? []).find((d) => d.district.toLowerCase() === postingCity)?.state ?? "";
    const nextActiveState = String(local.stateOverride ?? "").trim()
      || String(out.location?.state ?? "").trim()
      || String(local.activeState ?? "").trim()
      || postingState;
    commit((prev) => ({
      ...prev,
      me: { ...out.me, today: localToday() },
      clients: out.clients ?? [],
      ...(out.location ? { location: out.location } : {}),
      activeState: nextActiveState,
      schemas: out.schemas ?? {},
      history,
      session,
      visits,
      attachments,
      visitForms,
      form: form ?? prev.form,
      formSessionId: session?.id ?? prev.formSessionId,
      bootstrapAt: out.generatedAt,
      lastSyncAt: prev.lastSyncAt,
    }));
  }, [commit, contactsForClient]);

  const loadStateClients = useCallback(async (state: string) => {
    const dev = deviceRef.current;
    const name = String(state ?? "").trim();
    if (!dev?.token || !name) return;
    const current = stateRef.current;
    if (current?.clientsByState?.[name]) return;
    try {
      const out = await fetchStateClients(dev.token, name);
      commit((prev) => ({
        ...prev,
        clientsByState: { ...(prev.clientsByState ?? {}), [out.state || name]: out.clients ?? [] },
      }));
    } catch (e) {
      // Rolling deploy: an older Worker does not know ?state yet. Fall back to
      // its district list without breaking check-in; state-wide access starts
      // automatically once the Worker is promoted.
      if (!(e instanceof ApiError) || (e.status !== 400 && e.status !== 404)) return;
      const district = String(stateRef.current?.location?.district ?? "").trim();
      if (!district) return;
      try {
        const legacy = await fetchLegacyDistrictClients(dev.token, district);
        commit((prev) => ({
          ...prev,
          clientsByState: { ...(prev.clientsByState ?? {}), [name]: legacy.clients ?? [] },
        }));
      } catch { /* offline keeps the cached states */ }
    }
  }, [commit]);

  const updateLocation = useCallback(async (fix: GeoFix) => {
    const prev = stateRef.current;
    if (!prev) return;
    const override = String(prev.stateOverride ?? "").trim();
    const stops = prev.me?.districts ?? [];
    const local = detectLocalDistrict(override ? stops.filter((d) => d.state === override) : stops, fix.lat, fix.lon);
    const chosenState = override || local?.state || prev.activeState || prev.location?.state || "";
    const now = new Date().toISOString();
    const loc: FieldLocation = {
      memberId: prev.me?.member.id ?? "", lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy,
      capturedAt: fix.capturedAt, updatedAt: now, deviceId: prev.me?.device.id ?? "",
      district: local?.district ?? "", region: local?.region ?? "",
      state: chosenState,
      area: local?.district && prev.location?.district === local.district ? (prev.location?.area ?? "") : "",
    };
    commit((cur) => ({ ...cur, location: loc, activeState: chosenState }));
    if (chosenState) void loadStateClients(chosenState);
    const dev = deviceRef.current;
    if (dev?.token) {
      try {
        const out = await sendFieldLocation(dev.token, {
          lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy, capturedAt: fix.capturedAt,
          ...(override ? { state: override } : {}),
        });
        if (out.location) {
          commit((cur) => {
            const locked = String(cur.stateOverride ?? "").trim();
            return {
              ...cur,
              location: out.location,
              activeState: locked || out.location.state || cur.activeState,
            };
          });
          if (out.location.state) void loadStateClients(out.location.state);
        }
      } catch { /* offline keeps local detection */ }
    }
  }, [commit, loadStateClients]);

  const setActiveState = useCallback((raw: string) => {
    const prev = stateRef.current;
    if (!prev) return;
    const state = String(raw ?? "").trim();
    if (state && (prev.me?.states ?? []).length && !(prev.me?.states ?? []).includes(state)) return;
    const loc = prev.location;
    let nextLoc = loc ?? null;
    let nextState = state;
    if (state) {
      const stops = (prev.me?.districts ?? []).filter((d) => d.state === state);
      const hasCoords = !!loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon) && (loc.lat !== 0 || loc.lon !== 0);
      const pick = hasCoords && stops.length ? detectLocalDistrict(stops, loc!.lat, loc!.lon) : null;
      if (loc) nextLoc = { ...loc, state, district: pick?.district ?? "", region: pick?.region ?? loc.region ?? "" };
    } else {
      const stops = prev.me?.districts ?? [];
      const hasCoords = !!loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon) && (loc.lat !== 0 || loc.lon !== 0);
      const pick = hasCoords ? detectLocalDistrict(stops, loc!.lat, loc!.lon) : null;
      const postingCity = String(prev.me?.posting?.city ?? "").trim().toLowerCase();
      const postingState = stops.find((d) => d.district.toLowerCase() === postingCity)?.state ?? "";
      nextState = pick?.state ?? postingState ?? "";
      if (loc) nextLoc = { ...loc, state: nextState, district: pick?.district ?? "", region: pick?.region ?? "" };
    }
    commit((cur) => ({
      ...cur,
      stateOverride: state,
      activeState: nextState,
      ...(nextLoc ? { location: nextLoc } : {}),
    }));
    if (nextState) void loadStateClients(nextState);
    const dev = deviceRef.current;
    if (dev?.token && nextLoc && Number.isFinite(nextLoc.lat) && Number.isFinite(nextLoc.lon) && (nextLoc.lat !== 0 || nextLoc.lon !== 0)) {
      void sendFieldLocation(dev.token, {
        lat: nextLoc.lat, lon: nextLoc.lon, accuracy: nextLoc.accuracy, capturedAt: nextLoc.capturedAt,
        ...(state ? { state } : {}),
      }).catch(() => undefined);
    }
  }, [commit, loadStateClients]);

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
          patchSession(item.sessionId, {
            syncState: "synced",
            checkinReceivedAt: out.session.checkinReceivedAt,
            region: out.session.region || undefined,
            city: out.session.city || undefined,
          } as Partial<LocalSession>);
        } else if (item.kind === "visit") {
          const out: any = await submitVisit(dev.token, item.payload as any);
          const status = String(out?.draft?.status ?? "draft") as PhoneVisit["status"];
          const visitId = String(item.payload?.visitId ?? item.visitId ?? "");
          patchSession(item.sessionId, { visitSync: "synced", visitFiledAt: new Date().toISOString() });
          if (visitId) patchVisit(visitId, { synced: true, status, updatedAt: new Date().toISOString() });
        } else if (item.kind === "visit-update") {
          const visitId = String(item.payload?.visitId ?? item.visitId ?? "");
          const out = await updateVisit(dev.token, visitId, item.payload as any);
          patchSession(item.sessionId, { visitSync: "synced" });
          patchVisit(visitId, {
            synced: true, status: out.draft.status, updatedAt: out.draft.updatedAt ?? new Date().toISOString(),
          });
        } else if (item.kind === "attachment") {
          const localId = String(item.payload?.localId ?? "");
          const visitId = String(item.payload?.visitId ?? "");
          const blob = localId ? await readBlob(localId) : null;
          if (!blob) {
            throw new ApiError("File is missing on this phone — remove it and add it again", 400);
          }
          patchAttachment(localId, { status: "uploading" });
          const out = await uploadVisitAttachment(
            dev.token, visitId, String(item.payload?.kind ?? "file"), blob,
            String(item.payload?.name ?? "attachment"), String(item.payload?.mime ?? blob.type ?? ""),
          );
          patchAttachment(localId, { status: "synced", serverId: out.attachment.id, error: undefined, visitId });
          await deleteBlob(localId).catch(() => undefined);
        } else if (item.kind === "attachment-delete") {
          const visitId = String(item.payload?.visitId ?? "");
          const serverId = String(item.payload?.serverId ?? "");
          if (visitId && serverId) await deleteVisitAttachment(dev.token, visitId, serverId);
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
        const message = messageOf(e);
        if (e instanceof ApiError && e.status === 401) {
          setAuthBlocked(true);
          failure = message;
          break;
        }
        if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
          const failed = { ...item, error: message };
          await updateQueueItem(failed).catch(() => undefined);
          items = items.map((row) => (row.seq === item.seq ? failed : row));
          setQueueBoth(items);
          if (item.kind === "attachment" && item.payload?.localId) {
            patchAttachment(String(item.payload.localId), { status: "error", error: message });
          }
          failure = message;
          break;
        }
        // Network / 5xx: leave queued and retry on the next trigger.
        if (item.kind === "attachment" && item.payload?.localId) {
          patchAttachment(String(item.payload.localId), { status: "pending", error: undefined });
        }
        failure = message;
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
  }, [commit, patchAttachment, patchSession, patchVisit, setQueueBoth]);

  const syncRef = useRef(syncNow);
  syncRef.current = syncNow;

  const refreshBootstrap = useCallback(async () => {
    const dev = deviceRef.current;
    if (!dev?.token) return;
    try {
      const out = await fetchBootstrap(dev.token);
      applyBootstrap(out);
      const active = stateRef.current ? resolvedStateOf(stateRef.current) : "";
      if (active) void loadStateClients(active);
      setAuthBlocked(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setAuthBlocked(true);
      throw e;
    }
  }, [applyBootstrap, loadStateClients]);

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
        const active = stateRef.current ? resolvedStateOf(stateRef.current) : "";
        if (active) void loadStateClients(active);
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

  const enqueueMany = useCallback(async (items: Array<Omit<QueueItem, "seq">>) => {
    if (!items.length) return;
    for (const item of items) await enqueue(item);
    setQueueBoth(await readQueue());
    void syncRef.current();
  }, [setQueueBoth]);

  const saveForm = useCallback((form: VisitFormState) => {
    const sid = stateRef.current?.session?.id ?? stateRef.current?.formSessionId ?? "";
    commit((prev) => ({
      ...prev,
      form,
      formSessionId: sid,
      visitForms: sid ? { ...(prev.visitForms ?? {}), [sid]: form } : prev.visitForms,
    }));
  }, [commit]);

  const editSession = useCallback((sessionId: string) => {
    const prev = stateRef.current;
    if (!prev) return;
    const pool = [...(prev.history ?? []), ...(prev.session ? [prev.session] : [])];
    const found = pool.find((row) => row.id === sessionId);
    if (!found) return;
    const localVisit = found.visitId ? prev.visits?.[found.visitId] : undefined;
    const schemaKeys = (prev.schemas?.[found.clientType] ?? []).flatMap((section) => section.fields.map((f) => f.key));
    const form = prev.visitForms?.[sessionId]
      ?? (localVisit ? formFromVisit(localVisit, schemaKeys) : defaultForm(localToday(), found.clientType, contactsForClient(prev, found as LocalSession)));
    commit((cur) => ({
      ...cur,
      session: { ...(found as LocalSession), syncState: "synced" },
      form,
      formSessionId: sessionId,
      visitForms: { ...(cur.visitForms ?? {}), [sessionId]: form },
    }));
  }, [commit, contactsForClient]);

  const checkIn: FieldStore["checkIn"] = useCallback(async ({ clientId, clientName, clientType, unitId, unitName, fix, capturedAt }) => {
    const prev = stateRef.current;
    if (!prev || prev.session?.status === "active") throw new Error("You are already checked in");
    const id = newId();
    const now = new Date().toISOString();
    const at = capturedAt || now;
    const posting = prev.me?.posting;
    const activeState = String(prev.stateOverride ?? "").trim() || prev.activeState || prev.location?.state || resolvedStateOf(prev);
    const hasFix = !!fix && Number.isFinite(fix.lat) && Number.isFinite(fix.lon)
      && (fix.lat !== 0 || fix.lon !== 0);
    const region = prev.location?.region ?? posting?.region ?? "";
    const city = prev.location?.district || activeState || posting?.city || "";
    const session: LocalSession = {
      id, memberId: prev.me?.member.id ?? "", deviceId: prev.me?.device.id ?? "",
      region, city,
      clientId: clientId ?? "", clientName, clientType: clientType ?? "",
      unitId: unitId ?? "", unitName: unitName ?? "",
      status: "active", checkinAt: at, checkinReceivedAt: "",
      checkinLat: hasFix ? fix!.lat : 0, checkinLon: hasFix ? fix!.lon : 0,
      checkinAccuracy: hasFix ? fix!.accuracy : 0,
      checkoutAt: "", checkoutReceivedAt: "", checkoutLat: null, checkoutLon: null,
      checkoutAccuracy: null, checkoutGps: "", visitId: "", visitFiledAt: "",
      createdAt: now, updatedAt: now, syncState: "pending",
    };
    const contacts = contactsForClient(prev, session);
    const form = defaultForm(localToday(), clientType ?? "", contacts);
    commit((cur) => ({
      ...cur,
      session,
      form,
      formSessionId: id,
      visitForms: { ...(cur.visitForms ?? {}), [id]: form },
    }));
    await queueAfter({
      id: newId(), kind: "checkin", sessionId: id, createdAt: now,
      payload: {
        sessionId: id, clientId: clientId ?? "", clientName, clientType: clientType ?? "",
        unitId: unitId ?? "", unitName: unitName ?? "",
        state: activeState, district: prev.location?.district ?? "", region,
        ...(hasFix ? { lat: fix!.lat, lon: fix!.lon, accuracy: fix!.accuracy } : {}),
        capturedAt: at,
      },
    });
  }, [commit, contactsForClient, queueAfter]);

  const submitVisitForm: FieldStore["submitVisitForm"] = useCallback(async (input) => {
    const prev = stateRef.current;
    const session = prev?.session;
    if (!prev || !session || session.status === "cancelled") throw new Error("Check in at the client first");
    const contactsPayload = formContactsToPayload(input.contacts ?? []);
    const contactError = validateContacts(input.contacts ?? []);
    if (contactError) throw new Error(contactError);
    const check = validateRequirementFollowUp({ requirement: input.requirement, nextFollowUpAt: input.nextFollowUpAt });
    if (!check.ok) throw new Error(check.error);
    const primary = contactsPayload[0];
    const day = input.day || localToday();
    const clientType = input.clientType || session.clientType;
    const basePayload = {
      sessionId: session.id, day, clientType,
      keyContact: primary?.name || input.keyContact || "",
      designation: primary?.designation || input.designation || "",
      phone: primary?.phones?.[0] || input.phone || "",
      email: primary?.emails?.[0] || input.email || "",
      extra: input.extra ?? {},
      fields: input.fields ?? {},
      requirement: check.requirement,
      nextFollowUpAt: check.nextFollowUpAt,
      remarks: input.remarks ?? "",
      contacts: contactsPayload,
    };
    const now = new Date().toISOString();
    const existingVisitId = session.visitId || "";
    const visitId = existingVisitId || newId();
    const existingVisit = existingVisitId ? prev.visits?.[visitId] : undefined;
    const createPending = !existingVisitId || existingVisit?.synced === false;
    const formState: VisitFormState = {
      day, clientType,
      keyContact: basePayload.keyContact, designation: basePayload.designation,
      phone: basePayload.phone, email: basePayload.email,
      extra: { ...(input.extra ?? {}) }, remarks: basePayload.remarks,
      requirement: check.requirement,
      hasRequirement: Boolean(check.requirement),
      nextFollowUpAt: check.nextFollowUpAt,
      contacts: input.contacts,
    };
    const mapped = formMapped(formState, input.contacts?.[0], visitId, session.region);
    const localVisit: LocalVisit = {
      visitId, draftId: existingVisit?.draftId ?? "",
      status: createPending ? "pending_sync"
        : (existingVisit?.status && existingVisit.status !== "pending_sync" ? existingVisit.status : "draft"),
      day, clientType, mapped,
      extra: (input.extra ? Object.entries(input.extra).map(([key, value]) => ({ key, label: key, value: String(value ?? ""), type: "text" })) : []),
      contacts: contactsPayload, updatedAt: now, sessionId: session.id,
      synced: createPending ? false : true,
    };
    const currentQueue = await readQueue();
    const existingItem = currentQueue.find((item) =>
      item.kind === (createPending ? "visit" : "visit-update")
      && (item.visitId === visitId || item.payload?.visitId === visitId || item.sessionId === session.id));
    const queueItems: Array<Omit<QueueItem, "seq">> = [];
    if (existingItem?.seq !== undefined) {
      await updateQueueItem({ ...existingItem, payload: { ...basePayload, visitId, millName: session.clientName }, error: undefined });
      setQueueBoth(await readQueue());
    } else {
      queueItems.push({
        id: newId(), kind: createPending ? "visit" : "visit-update", sessionId: session.id,
        visitId, createdAt: now,
        payload: createPending
          ? { ...basePayload, visitId, millName: session.clientName }
          : { ...basePayload, visitId },
      });
    }
    const attachmentQueue: Array<Omit<QueueItem, "seq">> = [];
    const updatedAttachments = (prev.attachments ?? []).map((att) => {
      if (att.sessionId !== session.id || att.serverId || att.status === "synced") return att;
      const visitAtt = { ...att, visitId };
      const queued = currentQueue.some((item) => item.kind === "attachment" && item.payload?.localId === att.localId)
        || attachmentQueue.some((item) => item.payload?.localId === att.localId);
      if (!queued && att.status !== "error") {
        attachmentQueue.push({
          id: newId(), kind: "attachment", sessionId: session.id, visitId, createdAt: now,
          payload: { localId: att.localId, sessionId: session.id, visitId, name: att.name, mime: att.mime, kind: att.kind, bytes: att.bytes },
        });
      }
      return visitAtt;
    });
    const prevVisits = prev.visits ?? {};
    const nextVisit = existingItem?.seq !== undefined
      ? { ...localVisit, synced: !createPending }
      : localVisit;
    commit((cur) => ({
      ...cur,
      session: cur.session ? {
        ...cur.session, visitId, visitFiledAt: cur.session.visitFiledAt || now,
        visitSync: "pending", clientType,
      } : cur.session,
      form: formState,
      formSessionId: session.id,
      visitForms: { ...(cur.visitForms ?? {}), [session.id]: formState },
      visits: { ...prevVisits, [visitId]: nextVisit },
      attachments: updatedAttachments,
    }));
    if (queueItems.length || attachmentQueue.length) await enqueueMany([...queueItems, ...attachmentQueue]);
    else void syncRef.current();
  }, [commit, enqueueMany]);

  const addAttachment: FieldStore["addAttachment"] = useCallback(async (sessionId, file, kind) => {
    const localId = newId();
    await saveBlob(localId, file);
    const session = stateRef.current?.session;
    const record: LocalAttachment = {
      localId, sessionId, visitId: session?.id === sessionId ? (session.visitId || "") : "",
      name: file.name, mime: file.type || "application/octet-stream", bytes: file.size,
      kind, status: "pending", createdAt: new Date().toISOString(),
    };
    commit((prev) => ({ ...prev, attachments: [...(prev.attachments ?? []), record] }));
  }, [commit]);

  const removeAttachment: FieldStore["removeAttachment"] = useCallback(async (localId) => {
    const prev = stateRef.current;
    const row = prev?.attachments?.find((att) => att.localId === localId);
    if (!prev || !row) return;
    commit((cur) => ({ ...cur, attachments: (cur.attachments ?? []).filter((att) => att.localId !== localId) }));
    await deleteBlob(localId).catch(() => undefined);
    const currentQueue = await readQueue();
    for (const item of currentQueue) {
      if (item.kind === "attachment" && item.payload?.localId === localId && item.seq !== undefined) {
        await removeQueueItem(item.seq).catch(() => undefined);
      }
    }
    setQueueBoth(await readQueue());
    if (row.serverId && row.visitId) {
      const already = currentQueue.some((item) => item.kind === "attachment-delete" && item.payload?.serverId === row.serverId);
      if (!already) {
        await queueAfter({
          id: newId(), kind: "attachment-delete", sessionId: row.sessionId, visitId: row.visitId,
          createdAt: new Date().toISOString(),
          payload: { sessionId: row.sessionId, visitId: row.visitId, serverId: row.serverId },
        });
      }
    }
  }, [commit, queueAfter, setQueueBoth]);

  const checkOut: FieldStore["checkOut"] = useCallback(async (fix) => {
    const session = stateRef.current?.session;
    if (!session || session.status !== "active") throw new Error("No active check-in");
    const now = new Date().toISOString();
    // Timestamp is the tap moment — GPS (if any) only enriches coordinates.
    const capturedAt = now;
    const hasFix = !!fix && Number.isFinite(fix.lat) && Number.isFinite(fix.lon)
      && (fix.lat !== 0 || fix.lon !== 0);
    const gps = hasFix ? "ok" : "unavailable";
    commit((cur) => ({
      ...cur,
      session: cur.session ? {
        ...cur.session, status: "completed", checkoutAt: capturedAt,
        checkoutLat: hasFix ? fix!.lat : null, checkoutLon: hasFix ? fix!.lon : null,
        checkoutAccuracy: hasFix ? fix!.accuracy : null, checkoutGps: gps, checkoutSync: "pending",
      } : cur.session,
    }));
    await queueAfter({
      id: newId(), kind: "checkout", sessionId: session.id, createdAt: now,
      payload: {
        sessionId: session.id, capturedAt, gps,
        ...(hasFix ? { lat: fix!.lat, lon: fix!.lon, accuracy: fix!.accuracy } : {}),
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
    commit((prev) => ({
      ...prev,
      attachments: (prev.attachments ?? []).map((att) => (
        att.status === "error" ? { ...att, status: "pending", error: undefined } : att
      )),
    }));
    setSyncError(null);
    await syncRef.current();
  }, [commit, setQueueBoth]);

  const revertVisit = useCallback(async (sessionId: string) => {
    await removeSessionItems(sessionId, ["visit", "visit-update"]);
    setQueueBoth(await readQueue());
    commit((cur) => {
      if (!cur.session || cur.session.id !== sessionId) return cur;
      const visitId = cur.session.visitId;
      return {
        ...cur,
        session: { ...cur.session, visitSync: undefined },
        visits: visitId && cur.visits?.[visitId]
          ? { ...cur.visits, [visitId]: { ...cur.visits[visitId], synced: false, status: "pending_sync" } }
          : cur.visits,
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
  const activeState = state ? resolvedStateOf(state) : "";
  return {
    ready, me, clients: state?.clients ?? [],
    clientsByDistrict: state?.clientsByDistrict ?? {},
    clientsByState: state?.clientsByState ?? {},
    activeState,
    stateOverride: state?.stateOverride ?? "",
    location: state?.location ?? null,
    schemas: state?.schemas ?? {},
    session: state?.session ?? null, history: state?.history ?? [],
    form: state?.form ?? null,
    visits: state?.visits ?? {},
    attachments: state?.attachments ?? [],
    queue, online, syncing, syncError, authBlocked,
    lastSyncAt: state?.lastSyncAt ?? null,
    refreshBootstrap, loadStateClients, updateLocation, setActiveState, saveForm, editSession,
    checkIn, submitVisitForm, addAttachment, removeAttachment,
    checkOut, cancelSession, startNextVisit, retrySync, revertVisit, clearLocal,
  };
}
