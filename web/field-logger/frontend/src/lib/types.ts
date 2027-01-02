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

export interface DistrictChoice {
  district: string;
  state: string;
  region: string;
  lat: number;
  lon: number;
}

export interface FieldLocation {
  memberId: string;
  lat: number;
  lon: number;
  accuracy: number;
  capturedAt: string;
  updatedAt: string;
  deviceId: string;
  district: string;
  region: string;
  state: string;
  area: string;
}

export interface FieldMe {
  device: { id: string; label: string | null };
  member: { id: string; name: string };
  posting: FieldPosting | null;
  regions: string[];
  districts: DistrictChoice[];
  states: string[];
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

export interface ClientChoiceUnit {
  id: string;
  name: string;
  district: string;
  state: string;
  region: string;
}

export interface VisitContact {
  name: string;
  designation: string;
  phones: string[];
  emails: string[];
  primary?: boolean;
}

export interface ClientChoice {
  id: string;
  name: string;
  company: string;
  city: string;
  state: string;
  region: string;
  typeBase: string;
  units?: ClientChoiceUnit[];
  contacts?: VisitContact[];
}

export interface VisitAttachment {
  id: string;
  draftId: string;
  sessionId: string;
  memberId: string;
  visitId: string;
  name: string;
  mime: string;
  bytes: number;
  kind: string;
  createdAt: string;
}

export interface PhoneVisit {
  visitId: string;
  draftId: string;
  status: "draft" | "needs_review" | "confirmed" | "discarded";
  day: string;
  clientType: string;
  mapped: Record<string, string>;
  extra: Array<{ key: string; label: string; value: string; type: string }>;
  contacts: VisitContact[];
  updatedAt: string;
}

export interface FieldLocationInput {
  lat: number;
  lon: number;
  accuracy?: number;
  capturedAt?: string;
  state?: string;
  district?: string;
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
  unitId?: string;
  unitName?: string;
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
  pendingVisits?: VisitSession[];
  visits?: PhoneVisit[];
  attachments?: VisitAttachment[];
  location?: FieldLocation | null;
  generatedAt: string;
}

export interface CheckInPayload {
  sessionId: string;
  clientId?: string;
  clientName: string;
  clientType?: string;
  unitId?: string;
  unitName?: string;
  lat?: number;
  lon?: number;
  accuracy?: number;
  capturedAt: string;
  state?: string;
  district?: string;
  region?: string;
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
  millName?: string;
  keyContact?: string;
  designation?: string;
  phone?: string;
  email?: string;
  clientType: string;
  fields?: Record<string, string>;
  extra?: Record<string, string>;
  requirement?: string;
  nextFollowUpAt?: string;
  remarks?: string;
  contacts?: VisitContact[];
}

export interface ExpenseReceipt {
  id: string;
  name: string;
  mime: string;
  bytes: number;
  head: string;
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
  fares: number;
  hotelStay: number;
  outstationMeal: number;
  total: number;
  status: "draft" | "pending" | "approved" | "rejected";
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
  fares?: string;
  hotelStay?: string;
  outstationMeal?: string;
  lat?: number;
  lon?: number;
}

export const EXPENSE_HEADS = ["fares", "hotel", "meal"] as const;
export type ExpenseHead = (typeof EXPENSE_HEADS)[number];
export const EXPENSE_HEAD_LABELS: Record<ExpenseHead, string> = {
  fares: "Fares", hotel: "Hotel stay", meal: "Outstation meal",
};
