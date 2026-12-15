// lead-capture.ts — capture-row INSERT builders for the Lead Engine (mig 0238).
//
// One home for the capture column list: placeholders AND values derive from
// the same array, and values are read off the row by column NAME, so a
// placeholder/bind arity or order drift is impossible by construction.
// Dual-runtime safe: no imports, no I/O.
export const LEAD_COLS = [
  'id', 'dedupKey', 'leadNo', 'captureKind',
  'customerName', 'clientCompany', 'contactName', 'contactPhone', 'contactEmail',
  'location', 'region', 'assignedAgentId',
  'sourceName', 'sourceRaw', 'sourceRef',
  'productText', 'productId', 'qtyText', 'specText',
  'expectedRateAmount', 'expectedRateUnit', 'quotedRateAmount', 'quotedRateUnit',
  'status', 'outcome',
  'qualifiedBy', 'qualifiedByRole', 'qualifiedAt', 'qualifyNote',
  'disqualifyReason', 'reasonDetail', 'lostAt', 'wonAt',
  'enquiryId', 'estimateId', 'estNumber',
  'occurredAt', 'createdAt', 'updatedAt',
];

/** Full capture column list: ledger columns + pipeline columns. */
export const CAPTURE_COLS = [...LEAD_COLS, 'stage', 'rawText'];

function captureStatement(orIgnore: boolean): string {
  return (
    `INSERT ${orIgnore ? 'OR IGNORE ' : ''}INTO "core_lead" ` +
    `(${CAPTURE_COLS.map((c) => `"${c}"`).join(', ')}) VALUES (${CAPTURE_COLS.map(() => '?').join(',')})`
  );
}

/** Values in column order, straight off the row — never positional. */
export function captureValues(row: Record<string, any>): any[] {
  return CAPTURE_COLS.map((c) => (row as any)[c] ?? null);
}

/** INSERT a capture row (throws on conflict — the caller retries the leadNo). */
export async function insertCaptureRow(db: any, row: Record<string, any>): Promise<void> {
  await db.prepare(captureStatement(false)).bind(...captureValues(row)).run();
}

/** Idempotent INSERT (backfill + auto-capture). */
export async function insertCaptureRowIgnore(db: any, row: Record<string, any>): Promise<void> {
  await db.prepare(captureStatement(true)).bind(...captureValues(row)).run();
}
