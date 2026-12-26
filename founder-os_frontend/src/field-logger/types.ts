// field-logger/types.ts — Field Logger pairing console contracts.
//
// Backend mirror: founder-os_backend/src/modules/field-logger/pairing.ts
// (same names + semantics; the Worker re-checks everything).
export interface FieldPosting {
  memberId: string;
  region: string;
  city: string;
  assignedBy: string | null;
  assignedAt: string | null;
  updatedAt: string | null;
  member?: { id: string; name: string } | null;
}

export interface FieldDeviceRow {
  id: string;
  memberId: string;
  label: string | null;
  platform: string | null;
  pairedBy: string | null;
  createdAt: string | null;
  lastSeenAt: string | null;
  member?: { id: string; name: string } | null;
}

export interface FieldPairingCode {
  id: string;
  memberId: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
  member?: { id: string; name: string } | null;
}

export interface FieldPairingIssued extends FieldPairingCode {
  code: string;
}

export interface FieldVisitSession {
  id: string;
  memberId: string;
  memberName?: string;
  region: string;
  memberRegion?: string;
  city: string;
  memberCity?: string;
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

export interface FieldCheckInDraftSummary {
  id: string;
  status: "draft" | "needs_review" | "confirmed" | "discarded";
  day: string;
  matchName: string;
  reviewReasons: string[];
}

export interface FieldCheckInDetail {
  session: FieldVisitSession;
  draft: FieldCheckInDraftSummary | null;
}

export interface FieldStaffLocation {
  memberId: string;
  name: string;
  region: string;
  city: string;
  district?: string;
  state?: string;
  area?: string;
  lat?: number;
  lon?: number;
  accuracy?: number;
  capturedAt?: string;
  updatedAt?: string;
}

export interface FieldRegion {
  code: string;
  name: string;
  active: boolean;
  districts: string[];
  staff: {
    teamLeads: Array<{ id: string; name: string }>;
    members: Array<{ id: string; name: string; type: string }>;
  };
}
