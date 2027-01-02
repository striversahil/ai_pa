// offline.ts — IndexedDB state + ordered write queue for the field phone.
//
// The app shell is cached by the service worker; this file keeps the staffer's
// data (posted-city clients, schemas, active visit session, form draft, queued
// writes) on the device so check-in → visit → check-out works with no signal.
import type { ClientChoice, FieldLocation, FieldMe, PhoneVisit, SchemaSection, VisitSession } from "./types";

const DB_NAME = "fos-field-logger";
const DB_VERSION = 2;
const STATE_KEY = "state";

export type QueueKind = "checkin" | "visit" | "visit-update" | "checkout" | "cancel" | "attachment" | "attachment-delete";

export interface QueueItem {
  seq?: number;
  id: string;
  kind: QueueKind;
  sessionId: string;
  visitId?: string;
  payload: Record<string, unknown>;
  createdAt: string;
  error?: string;
}

export interface LocalSession extends VisitSession {
  syncState?: "pending" | "synced";
  visitSync?: "pending" | "synced";
  checkoutSync?: "pending" | "synced";
}

export interface VisitFormContact {
  name: string;
  designation: string;
  phone: string;
  email: string;
  primary: boolean;
}

export interface VisitFormState {
  day: string;
  clientType: string;
  keyContact: string;
  designation: string;
  phone: string;
  email?: string;
  extra: Record<string, string>;
  remarks: string;
  requirement?: string;
  hasRequirement?: boolean;
  nextFollowUpAt?: string;
  contacts?: VisitFormContact[];
}

export interface LocalVisit extends Omit<PhoneVisit, "status"> {
  status: PhoneVisit["status"] | "pending_sync";
  sessionId: string;
  synced?: boolean;
}

export interface LocalAttachment {
  localId: string;
  sessionId: string;
  visitId: string;
  serverId?: string;
  name: string;
  mime: string;
  bytes: number;
  kind: "photo" | "card" | "file";
  status: "pending" | "uploading" | "synced" | "error";
  error?: string;
  createdAt: string;
}

export interface OfflineState {
  version: 1;
  deviceId: string;
  me?: FieldMe;
  clients?: ClientChoice[];
  clientsByDistrict?: Record<string, ClientChoice[]>;
  clientsByState?: Record<string, ClientChoice[]>;
  activeState?: string;
  stateOverride?: string;
  location?: FieldLocation | null;
  schemas?: Record<string, SchemaSection[]>;
  session?: LocalSession | null;
  history?: VisitSession[];
  form?: VisitFormState | null;
  formSessionId?: string;
  visitForms?: Record<string, VisitFormState>;
  visits?: Record<string, LocalVisit>;
  attachments?: LocalAttachment[];
  lastSyncAt?: string;
  bootstrapAt?: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv", { keyPath: "key" });
        if (!db.objectStoreNames.contains("queue")) {
          const queue = db.createObjectStore("queue", { keyPath: "seq", autoIncrement: true });
          queue.createIndex("id", "id", { unique: true });
        }
        if (!db.objectStoreNames.contains("blobs")) {
          db.createObjectStore("blobs", { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB unavailable"));
    });
  }
  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
  });
}

function reqResult<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

export async function readState(deviceId: string): Promise<OfflineState | null> {
  try {
    const db = await openDb();
    const row: any = await reqResult(db.transaction("kv", "readonly").objectStore("kv").get(STATE_KEY));
    if (!row?.value || row.value.deviceId !== deviceId) return null;
    return row.value as OfflineState;
  } catch {
    return null;
  }
}

export async function writeState(state: OfflineState): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction("kv", "readwrite");
    tx.objectStore("kv").put({ key: STATE_KEY, value: state });
    await txDone(tx);
  } catch { /* storage full/private mode: in-memory UI still works */ }
}

export async function clearState(deviceId: string): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(["kv", "queue", "blobs"], "readwrite");
    tx.objectStore("kv").delete(STATE_KEY);
    tx.objectStore("queue").clear();
    tx.objectStore("blobs").clear();
    await txDone(tx);
  } catch { /* ignore */ }
}

// ── Attachment bytes (IndexedDB blobs; never in the JSON sync queue) ──────
export async function saveBlob(localId: string, blob: Blob): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction("blobs", "readwrite");
    tx.objectStore("blobs").put({ id: localId, blob });
    await txDone(tx);
  } catch { /* storage full/private mode */ }
}

export async function readBlob(localId: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    const row: any = await reqResult(db.transaction("blobs", "readonly").objectStore("blobs").get(localId));
    return row?.blob instanceof Blob ? row.blob : null;
  } catch {
    return null;
  }
}

export async function deleteBlob(localId: string): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction("blobs", "readwrite");
    tx.objectStore("blobs").delete(localId);
    await txDone(tx);
  } catch { /* ignore */ }
}

export async function readQueue(): Promise<QueueItem[]> {
  try {
    const db = await openDb();
    const rows = await reqResult(db.transaction("queue", "readonly").objectStore("queue").getAll());
    return (rows as QueueItem[]).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  } catch {
    return [];
  }
}

export async function enqueue(item: Omit<QueueItem, "seq">): Promise<QueueItem> {
  const db = await openDb();
  const tx = db.transaction("queue", "readwrite");
  const seq = await reqResult(tx.objectStore("queue").add(item));
  await txDone(tx);
  return { ...item, seq: Number(seq) };
}

export async function removeQueueItem(seq: number): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("queue", "readwrite");
  tx.objectStore("queue").delete(seq);
  await txDone(tx);
}

export async function updateQueueItem(item: QueueItem): Promise<void> {
  if (item.seq === undefined) return;
  const db = await openDb();
  const tx = db.transaction("queue", "readwrite");
  tx.objectStore("queue").put(item);
  await txDone(tx);
}

export async function removeSessionItems(sessionId: string, kinds: QueueKind[]): Promise<void> {
  const db = await openDb();
  const items = await readQueue();
  const tx = db.transaction("queue", "readwrite");
  for (const item of items) {
    if (item.sessionId === sessionId && kinds.includes(item.kind) && item.seq !== undefined) {
      tx.objectStore("queue").delete(item.seq);
    }
  }
  await txDone(tx);
}

export function formFromVisit(visit: LocalVisit, schemaKeys?: string[]): VisitFormState {
  const mapped = visit.mapped ?? {};
  const allowed = schemaKeys && schemaKeys.length ? new Set(schemaKeys) : null;
  const reserved = new Set([
    "checkinAt", "checkinReceivedAt", "checkinLatitude", "checkinLongitude", "checkinAccuracy",
    "checkoutAt", "checkoutReceivedAt", "checkoutLatitude", "checkoutLongitude",
    "checkoutAccuracy", "checkoutGps", "visitSessionId", "clientId",
  ]);
  const extra: Record<string, string> = {};
  for (const row of visit.extra ?? []) {
    if (!row?.key || reserved.has(row.key)) continue;
    if (allowed && !allowed.has(row.key)) continue;
    extra[row.key] = String(row.value ?? "");
  }
  const contacts = (visit.contacts ?? []).map((contact, index) => ({
    name: contact.name ?? "",
    designation: contact.designation ?? "",
    phone: (contact.phones ?? [])[0] ?? "",
    email: (contact.emails ?? [])[0] ?? "",
    primary: contact.primary ?? index === 0,
  }));
  const primary = contacts.find((row) => row.primary) ?? contacts[0];
  const requirement = mapped.requirement ?? "";
  return {
    day: visit.day || "",
    clientType: visit.clientType || "",
    keyContact: mapped.keyContact ?? primary?.name ?? "",
    designation: mapped.designation ?? primary?.designation ?? "",
    phone: mapped.phone ?? primary?.phone ?? "",
    email: mapped.email ?? primary?.email ?? "",
    extra,
    remarks: mapped.remarks ?? "",
    requirement,
    hasRequirement: requirement.trim().length > 0,
    nextFollowUpAt: mapped.nextFollowUpAt ?? "",
    contacts: contacts.length > 0 ? contacts : undefined,
  };
}

export function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}
