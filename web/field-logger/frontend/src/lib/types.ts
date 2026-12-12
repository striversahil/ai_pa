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

export interface VisitPayload {
  visitId: string;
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
