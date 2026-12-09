/**
 * Dispatch cash — expense-sheet paste parser (pure, no DB/framework imports).
 *
 * The floor books a Tally/Excel expense sheet by pasting it. Six columns are
 * DESCRIPTION (party, invoice, transporter, jhali charge, bilty charge, other
 * charges) and exactly one is money: SUB TOTAL. The charge heads are never
 * summed — the sheet's own total is what gets booked, so a corrected total is
 * never silently recomputed from its parts.
 *
 * MIRROR: founder-os_backend/src/automations/accounts/cash-import.ts — keep parseCashSheet,
 * cashEntryFor and cashDedupeKey semantically identical (the frontend draws
 * the paste preview, the backend performs the authoritative import).
 * Guard: scripts/guards/crm-cash-import.test.mjs.
 */
import { parseIndianMoney } from '@/debtors-tracker/parse';

/** One paste is a working sheet, not an archive — the cap keeps one Worker call small. */
export const CASH_IMPORT_MAX_ROWS = 200;

export type CashSheetMode = 'header' | 'positional' | 'none';

/** One parsed expense line: six description cells + the sheet's own money. */
export interface CashSheetRow {
  /** 1-based line in the pasted text, so a skipped row can be pointed at. */
  line: number;
  party: string;
  invoice: string;
  transporter: string;
  /** Display text for the charge head ("40", or the raw note when not a number). */
  jhali: string;
  bilty: string;
  other: string;
  amount: number;
}

export interface CashSheetSkip {
  line: number;
  reason: string;
}

export interface CashSheetPreview {
  mode: CashSheetMode;
  headerRowFound: boolean;
  rows: CashSheetRow[];
  skipped: CashSheetSkip[];
  total: number;
  /** A paste-level refusal (no SUB TOTAL column, too many rows, nothing usable). */
  problem: string | null;
}

/** The ledger row a parsed line becomes. */
export interface CashEntryDraft {
  day: string;
  direction: 'out';
  kind: 'expense';
  amount: number;
  party: string;
  ref: string;
  purpose: string;
  note: string;
}

type CashColumn = 'party' | 'invoice' | 'transporter' | 'jhali' | 'bilty' | 'other' | 'subtotal';

/** Header spellings the floor's sheets actually use; the first match wins. */
const COLUMNS: Record<CashColumn, string[]> = {
  party: ['PARTY NAME', 'PARTY', 'CUSTOMER NAME', 'CUSTOMER', 'CLIENT'],
  invoice: ['INVOICE NUM', 'INVOICE NO', 'INVOICE NUMBER', 'INVOICE'],
  transporter: ['TRANSPORTER NAME', 'TRANSPORTER', 'TRANSPORT'],
  jhali: ['JHALI CHARGE', 'JHALI'],
  bilty: ['BILTY CHARGE', 'BILTI CHARGE', 'BILTY', 'BILTI'],
  other: ['OTHER CHARGES', 'OTHER CHARGE', 'OTHER', 'DESCRIPTION', 'PARTICULARS'],
  subtotal: ['SUB TOTAL', 'SUBTOTAL', 'TOTAL AMOUNT', 'TOTAL EXPENSE', 'TOTAL EXPENSES', 'AMOUNT', 'TOTAL'],
};

const DESC_COLUMNS: CashColumn[] = ['party', 'invoice', 'transporter', 'jhali', 'bilty', 'other'];
const POSITIONAL: CashColumn[] = [...DESC_COLUMNS, 'subtotal'];

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

/** Clipboard cell → one trimmed line (strips the zero-width chars Excel loves). */
function clean(value: unknown): string {
  return String(value ?? '')
    .replace(/[\u200b\u200e\u200f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Header comparison key: "Sub-Total " → "SUB TOTAL". */
function headerKey(value: unknown): string {
  return String(value ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

interface SheetRecord {
  cells: string[];
  line: number;
}

/**
 * Excel clipboard → rows. A cell containing a tab, newline or quote is wrapped
 * in "…" by Excel; keeping those whole means a description with a line break
 * never splits one expense into two.
 */
function tokenize(text: string): SheetRecord[] {
  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  const records: SheetRecord[] = [];
  let cells: string[] = [];
  let field = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  const endField = () => { cells.push(field); field = ''; };
  const endRow = () => { endField(); records.push({ cells, line: rowLine }); cells = []; };
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 1; }
        else quoted = false;
      } else {
        if (ch === '\n') line += 1;
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field === '') { quoted = true; continue; }
    if (ch === '\t') { endField(); continue; }
    if (ch === '\n') { endRow(); line += 1; rowLine = line; continue; }
    field += ch;
  }
  if (field !== '' || cells.length > 0) endRow();
  return records;
}

function findColumn(keys: string[], aliases: string[]): number {
  for (const alias of aliases) {
    const at = keys.indexOf(alias);
    if (at >= 0) return at;
  }
  return -1;
}

function headerIndexes(cells: string[]): Partial<Record<CashColumn, number>> | null {
  const keys = cells.map(headerKey);
  const indexes: Partial<Record<CashColumn, number>> = {};
  for (const column of POSITIONAL) {
    const at = findColumn(keys, COLUMNS[column]);
    if (at >= 0) indexes[column] = at;
  }
  const described = DESC_COLUMNS.filter((column) => indexes[column] !== undefined).length;
  return indexes.subtotal !== undefined && described >= 1 ? indexes : null;
}

function rowLooksLikeHeader(cells: string[]): boolean {
  const keys = cells.map(headerKey);
  const named = DESC_COLUMNS.filter((column) => findColumn(keys, COLUMNS[column]) >= 0).length;
  return named >= 2 && findColumn(keys, COLUMNS.subtotal) >= 0;
}

/** Charge heads are description: keep the figure as typed; "0" joins nothing. */
function moneyText(raw: string): string {
  if (!raw) return '';
  const n = parseIndianMoney(raw);
  if (n === null) return raw;
  if (n === 0) return '';
  return String(round2(n));
}

function toRow(
  cells: string[],
  indexes: Partial<Record<CashColumn, number>>,
  line: number,
): { row?: CashSheetRow; reason?: string } {
  const cell = (column: CashColumn): string => {
    const at = indexes[column];
    return at === undefined ? '' : clean(cells[at] ?? '');
  };
  const party = cell('party');
  const invoice = cell('invoice');
  const transporter = cell('transporter');
  const jhali = moneyText(cell('jhali'));
  const bilty = moneyText(cell('bilty'));
  const other = cell('other');
  const amount = parseIndianMoney(cell('subtotal'));
  if (amount === null) return { reason: 'no SUB TOTAL amount' };
  if (!(amount > 0)) return { reason: 'SUB TOTAL must be more than 0' };
  if (!party && !invoice && !transporter && !jhali && !bilty && !other) {
    return { reason: 'amount only — read as a sheet total, not an expense' };
  }
  return { row: { line, party, invoice, transporter, jhali, bilty, other, amount: round2(amount) } };
}

function pushRow(preview: CashSheetPreview, row: CashSheetRow): void {
  preview.rows.push(row);
  preview.total = round2(preview.total + row.amount);
  if (preview.rows.length > CASH_IMPORT_MAX_ROWS) {
    preview.problem = 'This paste has more than ' + CASH_IMPORT_MAX_ROWS + ' expense rows — split the sheet.';
  }
}

function emptyPreview(mode: CashSheetMode, headerRowFound: boolean): CashSheetPreview {
  return { mode, headerRowFound, rows: [], skipped: [], total: 0, problem: null };
}

function parsePositional(records: SheetRecord[]): CashSheetPreview {
  const preview = emptyPreview('positional', false);
  const indexes = Object.fromEntries(POSITIONAL.map((column, at) => [column, at])) as Record<CashColumn, number>;
  for (const record of records) {
    const cells = record.cells.slice();
    while (cells.length > 7 && clean(cells[cells.length - 1]) === '') cells.pop();
    if (cells.length !== 7) {
      preview.skipped.push({ line: record.line, reason: 'expected 7 columns — include the header row for any other layout' });
      continue;
    }
    const parsed = toRow(cells, indexes, record.line);
    if (parsed.row) pushRow(preview, parsed.row);
    else preview.skipped.push({ line: record.line, reason: parsed.reason ?? 'skipped' });
  }
  return preview;
}

function parseWithHeader(
  records: SheetRecord[],
  indexes: Partial<Record<CashColumn, number>>,
  headerCells: string[],
): CashSheetPreview {
  const preview = emptyPreview('header', true);
  const headerSignature = headerCells.map(clean).join('|');
  for (const record of records) {
    if (record.cells.map(clean).join('|') === headerSignature || rowLooksLikeHeader(record.cells)) {
      preview.skipped.push({ line: record.line, reason: 'repeated header row' });
      continue;
    }
    const parsed = toRow(record.cells, indexes, record.line);
    if (parsed.row) pushRow(preview, parsed.row);
    else preview.skipped.push({ line: record.line, reason: parsed.reason ?? 'skipped' });
  }
  return preview;
}

/**
 * Parse a pasted expense sheet. Header mode finds the columns by name (any
 * order, extra columns fine); a headerless paste is read as the 7 columns
 * above. Every skipped line carries its source line + a human reason.
 */
export function parseCashSheet(text: string): CashSheetPreview {
  const records = tokenize(text).filter((record) => record.cells.some((value) => clean(value) !== ''));
  if (records.length === 0) {
    return { ...emptyPreview('none', false), problem: 'Nothing to parse — copy the expense sheet and paste it here.' };
  }
  const header = headerIndexes(records[0].cells);
  if (header) {
    const preview = parseWithHeader(records.slice(1), header, records[0].cells);
    if (preview.rows.length === 0) {
      return {
        ...preview,
        problem: preview.skipped.length
          ? 'No bookable rows — every line was skipped (see below).'
          : 'Only a header row was pasted — the expense rows are missing.',
      };
    }
    return preview;
  }
  const keys = records[0].cells.map(headerKey);
  const described = DESC_COLUMNS.filter((column) => findColumn(keys, COLUMNS[column]) >= 0).length;
  if (described >= 2) {
    return {
      ...emptyPreview('none', true),
      problem: 'No SUB TOTAL column in the header row — include the header exactly as copied.',
    };
  }
  return parsePositional(records);
}

/** The ledger row: party + invoice + charge narrative, transporter in the note. */
export function cashEntryFor(row: CashSheetRow, day: string): CashEntryDraft {
  const parts = [
    row.jhali ? 'Jhali ' + row.jhali : '',
    row.bilty ? 'Bilty ' + row.bilty : '',
    row.other,
  ].filter(Boolean);
  return {
    day,
    direction: 'out',
    kind: 'expense',
    amount: round2(row.amount),
    party: row.party,
    ref: row.invoice,
    purpose: parts.join(' · ') || (row.party ? '' : 'Imported expense'),
    note: row.transporter ? 'Transporter: ' + row.transporter : '',
  };
}

const keyPart = (value: unknown): string => String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Identity of a booked row, for re-paste protection: same day + every visible
 * field. Rows are only compared against rows already in the ledger, so one
 * sheet can legitimately list two identical charges — but pasting that sheet
 * twice, or retrying after a partial failure, cannot double-book the cash.
 */
export function cashDedupeKey(entry: {
  day?: unknown;
  direction?: unknown;
  kind?: unknown;
  amount?: unknown;
  party?: unknown;
  ref?: unknown;
  purpose?: unknown;
  note?: unknown;
}): string {
  return [
    keyPart(entry.day),
    keyPart(entry.direction),
    keyPart(entry.kind),
    round2(Number(entry.amount) || 0).toFixed(2),
    keyPart(entry.party),
    keyPart(entry.ref),
    keyPart(entry.purpose),
    keyPart(entry.note),
  ].join('\u0001');
}
