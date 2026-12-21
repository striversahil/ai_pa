// Extracted verbatim from types.ts by scripts/refactor/split-module.mjs.
// types.ts re-exports everything public here, so existing imports keep working.
import type { AsOfCoverage, AsOfMovement, BucketMovement } from '../as-of'; import type { DebtorsPerformance } from '../performance';

export interface DebtorRow {
  customerName: string;
  invoiceNo: string;
  invoiceDate: string | null;
  creditPeriodDays: number | null;
  dueDate: string | null;
  invoiceAmount: number;
  /**
   * Parsed "Amount Received" (blank/— cell → 0). `baseReceivedBlank` is true
   * when the cell carried no numeric money — the importer then treats the
   * collections ledger as NOT included in the pasted base (see service.ts).
   */
  baseReceived: number;
  baseReceivedBlank: boolean;
  balanceReceivable: number | null;
  contactName: string;
  contactPhone: string;
  contactMail: string;
  lastCallDate: string | null;
  callStatus: string;
  paymentStatus: string;
  remarks: string;
  accountStatus: string;
  mis: string;
  accountsRemarks: string;
  employee: string;
  state: string;
  region: string;
  ledgerLink: string;
}

export interface CollectionRow {
  collectionDate: string | null;
  customerName: string;
  invoiceNo: string;
  /** Receipt/transaction reference from the source export (optional). */
  receiptNo: string;
  amount: number;
  mode: string;
  remarks: string;
  weekStart: string;
}

/** A same-invoice-no / different-customer collision found during import. */
/** Resulting ledger collision: one invoice no. across multiple customers. */
export interface InvoiceNoConflict {
  invoiceNo: string;
  customers: string[];
}

export interface ImportConflict {
  invoiceNo: string;
  customerName: string;
  existingCustomerName: string;
  reason: string;
}

export interface DebtorImportReport {
  /** Parsed invoice rows. */
  parsed: number;
  created: number;
  updated: number;
  /** Unmatched collections re-booked onto invoices by matching invoice no. */
  rebooked: number;
  /** Soft-deleted rows brought back by this paste. */
  restored: number;
  /** Same invoice no under another customer — kept as separate receivables. */
  conflicts: ImportConflict[];
  /** Invoice PDFs re-linked after a wipe + re-paste (reset never deletes them). */
  pdfsRelinked?: number;
  skippedLines: number;
  skipped: string[];
  /**
   * Chunked apply (a 1,000-row paste used to be one ~2,000-query invocation and
   * was killed with a bare 503). The client re-POSTs the same text with
   * `cursor` until `done`; every write is an idempotent upsert, so a retry of
   * the same cursor is safe. Omitted by in-process callers = whole paste.
   */
  cursor?: number;
  total?: number;
  done?: boolean;
}

export interface CollectionImportReport extends DebtorImportReport {
  /** Exact re-paste rows skipped because the receipt already exists. */
  duplicated: number;
  /** Advance placeholders adopted or soft-deleted as the same real receipt. */
  merged: number;
  matchedByInvoice: number;
  matchedByCustomer: number;
  advances: number;
  unmatched: number;
}

/** Live-updated dashboard payload — GET /api/debtors-tracker/data. */
export interface DebtorsTrackerPayload {
  summary: SummaryRow;
  customers: CustomerAgeingRow[];
  invoices: LiveInvoice[];
  collections: LiveCollection[];
  /**
   * TEMPORARY (2026-11-13): manual accountant Top pins (customer keys).
   * Mirror: founder-os_frontend/src/debtors-tracker/types.ts — keep identical.
   * The Top chip is the union of these + the client-side auto top-N by
   * gross due. Drop with migration 0140.
   */
  topPicks: string[];
  /**
   * TEMPORARY (2026-11-13): shared auto Top-N size (accountant-set,
   * `debtors:top_n`). Mirror: frontend types.ts — keep identical.
   */
  topN: number;
  /** Live Sales region catalog names — mirror: frontend types.ts. */ regions: { code: string; name: string }[];
  /** Week/month receipts split by the invoice ageing bucket on receipt date. */
  receiptAgeing: ReceiptAgeingSplit;
  performance: DebtorsPerformance;
  /** Latest reminder attempts (dry-run now, live later). */
  reminders: LiveReminder[];
  meta: {
    asOfIST: string;
    totalInvoices: number;
    totalCollections: number;
    /** True when WABA Cloud API credentials are present in the runtime. */
    reminderConfigured: boolean;
    /** 'live' only when credentials + the live flag are both set. */
    reminderMode: 'dry_run' | 'live';
    reminderRunDay: string;
    /** Same invoice no. under multiple customers — review, never auto-merge. */
    invoiceConflicts: InvoiceNoConflict[];
    /** Historical ("as of") view — read-only, rebuilt from dated rows. */
    isHistorical: boolean;
    /** Comparison point when a range is active (`from` < asOf), else null. */
    rangeFrom: string | null;
    /** What the ledger can speak about; the picker clamps to these dates. */
    coverage: AsOfCoverage;
    /** Plain-language limits shown in the banner (never hide a caveat). */
    caveats: string[];
  };
  /** Then-vs-now comparison. Present only when `from` is supplied. */
  compare?: DebtorsAsOfCompare;
}

export interface SummaryRow {
  totalReceivable: number;
  notDue: number;
  grossDue: number;
  advanceReceived: number;
  netDue: number;
  bucket0to30: number;
  bucket31to60: number;
  bucket61to90: number;
  bucket91to180: number;
  bucketAbove180: number;
  above90Total: number;
  invoiceCount: number;
  collectionCount: number;
  customerCount: number;
}

export interface DebtorsAsOfPoint {
  asOfIST: string;
  summary: SummaryRow;
}

/** Payload `compare` block — mirrors founder-os_frontend/src/debtors-tracker/types.ts. */
export interface DebtorsAsOfCompare {
  from: string;
  to: string;
  then: DebtorsAsOfPoint;
  now: DebtorsAsOfPoint;
  movement: AsOfMovement;
  /** Invoice bucket transitions (then → now) for bills visible at both dates. */
  migration: BucketMovement[];
}

export interface CustomerAgeingRow {
  customerName: string;
  /** Normalized identity key used by the contact master + reminder log. */
  customerKey: string;
  phone: string;
  email: string;
  region: string;
  whatsappOptIn: boolean;
  notes: string;
  /** CRM follow-up state ('' = unset) + latest remark mirror. Sales-editable. */
  situation: string;
  situationRemarks: string;
  situationUpdatedAt: string | null;
  situationUpdatedBy: string;
  /** Current promised-to-pay date (IST) + picked day count. */
  promisedDate: string | null;
  promisedDays: number | null;
  promisedAt: string | null;
  promisedBy: string;
  /** Dated CRM remark log (count + newest timestamp). */
  remarkCount: number;
  lastRemarkAt: string | null;
  lastReminderAt: string | null;
  lastReminderStatus: string;
  /** Latest follow-up across the customer's invoices (sales workflow). */
  lastFollowUpDate: string | null;
  lastFollowUpStatus: string;
  totalReceivable: number;
  notDue: number;
  bucket0to30: number;
  bucket31to60: number;
  bucket61to90: number;
  bucket91to180: number;
  bucketAbove180: number;
  grossDue: number;
  advanceReceived: number;
  netDue: number;
  invoiceCount: number;
  /** Latest invoice date across all of the customer's invoices (null = none dated). */
  lastInvoiceDate: string | null;
  /** Comparison (as-of `from`) balances — present only with a range. */
  thenGrossDue?: number;
  thenNetDue?: number;
}

export interface LiveInvoice {
  id: string;
  customerName: string;
  invoiceNo: string;
  invoiceDate: string | null;
  creditPeriodDays: number | null;
  dueDate: string | null;
  invoiceAmount: number;
  baseReceived: number;
  ledgerReceived: number;
  effectiveReceived: number;
  balance: number;
  daysOverdue: number | null;
  /** Derived helpers (never pasted) — ageing inferred from the invoice date. */
  daysSinceInvoice: number | null;
  dueMonth: string;
  invoiceWeekStart: string | null;
  dueWeekStart: string | null;
  bucket: Bucket | 'PAID';
  contactName: string;
  contactPhone: string;
  contactMail: string;
  lastCallDate: string | null;
  callStatus: string;
  paymentStatus: string;
  remarks: string;
  accountStatus: string;
  mis: string;
  accountsRemarks: string;
  employee: string;
  state: string;
  region: string;
  ledgerLink: string;
  lastImportAt: string | null;
  importedBy: string;
  /** Primary invoice PDF (bulk-zip or manual). Null when no PDF attached yet. */
  invoicePdf: {
    id: string;
    fileName: string;
    url: string;
    source: string;
    uploadedBy: string;
    /** Invoice number read from INSIDE the PDF (`FY/serial`); '' = not audited. */
    contentKey: string;
  } | null;
}

export type Bucket = 'NOT_DUE' | 'D0' | 'D31' | 'D61' | 'D91' | 'D181';

export type ReceiptBucketKey = Bucket | 'ADVANCE';

export interface ReceiptBucketCell {
  amount: number;
  count: number;
}

export interface ReceiptBucketWindow {
  total: number;
  count: number;
  /** Inclusive ISO date range this window covers (for the drill-down labels). */
  from: string;
  to: string;
  buckets: Record<ReceiptBucketKey, ReceiptBucketCell>;
}

/** Collections split by the invoice bucket they cleared on the receipt date. */
export interface ReceiptAgeingSplit {
  week: ReceiptBucketWindow;
  /** Previous Monday–Sunday, so the week just gone can be compared. */
  lastWeek: ReceiptBucketWindow;
  month: ReceiptBucketWindow;
}

export interface LiveCollection {
  id: string;
  customerName: string;
  invoiceNo: string;
  receiptNo: string;
  collectionDate: string | null;
  amount: number;
  mode: string;
  remarks: string;
  matchStatus: string;
  resolvedInvoiceId: string | null;
  /** Ageing bucket this receipt cleared at its own date (null when undated). */
  receiptBucket: ReceiptBucketKey | null;
  createdAt: string;
}

export type CustomerLedgerEntryType = 'invoice' | 'sheet_received' | 'receipt';

/** One debit/credit line in a customer's complete statement. */
export interface CustomerLedgerEntry {
  id: string;
  /** ISO date where known; null entries sort last. */
  date: string | null;
  type: CustomerLedgerEntryType;
  reference: string;
  invoiceNo: string;
  description: string;
  debit: number;
  credit: number;
  /** Running balance after this line. */
  balance: number;
  /** Bucket for invoices; match status (invoice/customer/advance/none) for receipts. */
  status: string;
  /** Primary invoice PDF for invoice/sheet lines; null when none attached.
   *  Always null on receipt lines.
   *  MIRROR: frontend `src/debtors-tracker/types.ts` `CustomerLedgerEntry` —
   *  keep the shape identical (`LiveInvoice.invoicePdf` shape). */
  invoicePdf: {
    id: string;
    fileName: string;
    url: string;
    source: string;
    uploadedBy: string;
    /** Invoice number read from INSIDE the PDF (`FY/serial`); '' = not audited. */
    contentKey: string;
  } | null;
}

export interface CustomerLedgerTotals {
  invoiceCount: number;
  receiptCount: number;
  totalInvoiced: number;
  itemizedReceived: number;
  sheetReceived: number;
  totalReceived: number;
  /** Sum of invoice balances (after itemized receipts + sheet adjustments). */
  invoiceBalance: number;
  /** Advance + unmatched receipts, shown as credits but not applied to an invoice. */
  unappliedReceived: number;
  /** invoiceBalance − unappliedReceived. */
  netReceivable: number;
}

/** TEMPORARY (2026-11-13): one manual accountant Top pin. Drop with 0140. */
export interface TopPick {
  customerKey: string;
  customerName: string;
  pickedBy: string;
  createdAt: string;
}

/** GET /api/debtors-tracker/customers/:customerKey/ledger */
export interface CustomerLedger {
  customerKey: string;
  customerName: string;
  phone: string;
  email: string;
  region: string;
  asOfIST: string;
  entries: CustomerLedgerEntry[];
  totals: CustomerLedgerTotals;
  /** Rows that are advances or unmatched receipts (still present in entries). */
  unappliedReceiptIds: string[];
}

export interface LiveReminder {
  id: string;
  customerKey: string;
  customerName: string;
  phone: string;
  channel: string;
  status: string;
  amount: number;
  invoiceCount: number;
  invoiceNos: string;
  oldestDueDate: string | null;
  message: string;
  error: string;
  runDay: string;
  trigger: string;
  createdAt: string;
}
