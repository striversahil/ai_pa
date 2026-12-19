// types.ts — Field Logger server contracts.
//
// Mirror of the worker's field-logger module (same names + semantics). The
// worker re-checks everything; the phone never trusts its own copy.
export interface FieldPosting {
  memberId: string;
  region: string;
  city: string;
  assignedBy: string | null;
  assignedAt: string | null;
  updatedAt: string | null;
}

export interface FieldPairResult {
  token: string;
  device: { id: string; label: string | null };
  member: { id: string; name: string };
  posting: FieldPosting | null;
}

export interface FieldMe {
  device: { id: string; label: string | null };
  member: { id: string; name: string };
  posting: FieldPosting | null;
  clientTypes: string[];
  today: string;
}

export interface SchemaField {
  key: string;
  label: string;
  type: string;
  options: string[];
  required: boolean;
}

export interface SchemaSection {
  key: string;
  title: string;
  fields: SchemaField[];
}

export interface ClientChoice {
  id: string;
  name: string;
  company: string;
  city: string;
  region: string;
  typeBase: string;
}

export interface FieldLocationInput {
  lat: number;
  lon: number;
  accuracy?: number;
  capturedAt?: string;
}

export interface NextVisitStop {
  district: string;
  lat: number;
  lon: number;
  distanceMeters: number;
  durationSeconds: number;
}

export interface NextVisitResult {
  ok: true;
  provider: string;
  current: { lat: number; lon: number; accuracy: number; capturedAt: string };
  currentDistrict: string | null;
  best: NextVisitStop;
  next: NextVisitStop[];
  ordered: NextVisitStop[];
  excluded: string[];
  route: { distanceMeters: number; durationSeconds: number };
}

export interface VisitSession {
  id: string;
  memberId: string;
  deviceId: string;
  region: string;
  city: string;
  clientId: string;
  clientName: string;
  clientType: string;
  status: "active" | "completed" | "cancelled";
  checkinAt: string;
  checkinReceivedAt: string;
  checkinLat: number;
  checkinLon: number;
  checkinAccuracy: number;
  checkoutAt: string;
  checkoutReceivedAt: string;
  checkoutLat: number | null;
  checkoutLon: number | null;
  checkoutAccuracy: number | null;
  checkoutGps: "ok" | "unavailable" | "";
  visitId: string;
  visitFiledAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface FieldBootstrap {
  me: FieldMe;
  clients: ClientChoice[];
  schemas: Record<string, SchemaSection[]>;
  active: VisitSession | null;
  sessions: VisitSession[];
  generatedAt: string;
}

export interface CheckInPayload {
  sessionId: string;
  clientId?: string;
  clientName: string;
  clientType?: string;
  lat: number;
  lon: number;
  accuracy?: number;
  capturedAt: string;
}

export interface CheckOutPayload {
  sessionId: string;
  lat?: number;
  lon?: number;
  accuracy?: number;
  capturedAt: string;
  gps: "ok" | "unavailable";
}

export interface VisitPayload {
  visitId: string;
  sessionId: string;
  day: string;
  millName: string;
  keyContact?: string;
  designation?: string;
  phone?: string;
  clientType: string;
  fields?: Record<string, string>;
  extra?: Record<string, string>;
  remarks?: string;
}

export interface ExpenseReceipt {
  id: string;
  name: string;
  mime: string;
  bytes: number;
}

export interface FieldExpense {
  id: string;
  memberId: string;
  day: string;
  region: string;
  city: string;
  fromPlace: string;
  toPlace: string;
  dealerName: string;
  localFares: number;
  stationFares: number;
  hotelStay: number;
  outstationMeal: number;
  total: number;
  status: "pending" | "approved" | "rejected";
  submittedAt: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  receipts: ExpenseReceipt[];
}

export interface ExpenseInput {
  day: string;
  fromPlace: string;
  toPlace: string;
  dealerName: string;
  localFares?: string;
  stationFares?: string;
  hotelStay?: string;
  outstationMeal?: string;
}
