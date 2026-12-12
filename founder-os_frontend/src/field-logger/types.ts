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
