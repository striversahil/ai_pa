import ExcelJS from "exceljs";
import { parse } from "csv-parse/sync";

export interface ParsedSheet {
  headers: string[];
  rows: Array<Record<string, string>>;
  totalRows: number;
}

const MAX_ROWS = 50000;
const MAX_COLUMNS = 40;

function cellText(cell: ExcelJS.Cell): string {
  const value = cell.value;
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    const object = value as unknown as Record<string, unknown>;
    if (object.result !== undefined && object.result !== null) return String(object.result);
    if (Array.isArray(object.richText)) {
      return object.richText
        .map((part) => String((part as { text?: string }).text || ""))
        .join("");
    }
    if (typeof object.text === "string") return object.text;
    if (typeof object.hyperlink === "string") return String(object.text || object.hyperlink);
  }
  return cell.text || String(value);
}

function matrixFromWorkbook(workbook: ExcelJS.Workbook): string[][] {
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error("The workbook does not contain a worksheet.");
  const rowCount = Math.min(sheet.rowCount, MAX_ROWS + 5);
  const columnCount = Math.min(sheet.columnCount, MAX_COLUMNS);
  const matrix: string[][] = [];
  for (let rowIndex = 1; rowIndex <= rowCount; rowIndex += 1) {
    const row = sheet.getRow(rowIndex);
    const values: string[] = [];
    for (let columnIndex = 1; columnIndex <= columnCount; columnIndex += 1) {
      values.push(cellText(row.getCell(columnIndex)).trim());
    }
    matrix.push(values);
  }
  return matrix;
}

function normalizeMatrix(matrix: string[][]): ParsedSheet {
  if (matrix.length === 0) throw new Error("The sheet is empty.");
  const headerIndex = matrix.findIndex(
    (row) =>
      row.filter(Boolean).length >= 2 &&
      row.some((cell) => /phone|mobile|whatsapp|number|contact/i.test(cell))
  );
  const index = headerIndex >= 0 ? headerIndex : matrix.findIndex((row) => row.some(Boolean));
  if (index < 0) throw new Error("Could not find a header row.");
  const headerCells = matrix[index];
  const seen = new Map<string, number>();
  const headers = headerCells.map((cell, column) => {
    const base = (cell || "Column " + (column + 1)).trim();
    const count = seen.get(base) || 0;
    seen.set(base, count + 1);
    return count === 0 ? base : base + " (" + (count + 1) + ")";
  });
  const rows: Array<Record<string, string>> = [];
  for (let rowIndex = index + 1; rowIndex < matrix.length; rowIndex += 1) {
    const values = matrix[rowIndex];
    if (!values.some(Boolean)) continue;
    const record: Record<string, string> = {};
    headers.forEach((header, column) => {
      record[header] = values[column] || "";
    });
    rows.push(record);
    if (rows.length > MAX_ROWS) {
      throw new Error("This file has more than " + MAX_ROWS + " rows. Split it into smaller campaigns.");
    }
  }
  if (rows.length === 0) throw new Error("No data rows were found under the header.");
  return { headers, rows, totalRows: rows.length };
}

export async function parseSpreadsheet(buffer: Buffer, filename: string): Promise<ParsedSheet> {
  if (buffer.length > 15 * 1024 * 1024) {
    throw new Error("The file is larger than 15 MB.");
  }
  const lower = filename.toLowerCase();
  if (lower.endsWith(".csv")) {
    const records = parse(buffer, {
      bom: true,
      relax_column_count: true,
      skip_empty_lines: true,
      trim: true,
    }) as string[][];
    return normalizeMatrix(records);
  }
  if (!lower.endsWith(".xlsx")) {
    throw new Error("Upload an .xlsx or .csv file. Macro-enabled workbooks are not accepted.");
  }
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  return normalizeMatrix(matrixFromWorkbook(workbook));
}

function key(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export interface AutoMapping {
  phone: string;
  vars: Record<string, string>;
  media?: string;
  optIn?: string;
}

export function autoMap(headers: string[], variables: string[], hasMedia: boolean): AutoMapping {
  const used = new Set<string>();
  const exactPhone = headers.find((header) =>
    ["phone", "phonenumber", "mobile", "mobilenumber", "whatsapp", "whatsappnumber", "number", "contact", "contactnumber"].includes(key(header))
  );
  const loosePhone = headers.find((header) => key(header).includes("phone") || key(header).includes("mobile"));
  const phone = exactPhone || loosePhone || headers[0];
  used.add(phone);

  const vars: Record<string, string> = {};
  variables.forEach((variable, index) => {
    let match = headers.find((header) => key(header) === key(variable));
    if (!match) match = headers.find((header) => key(header) === "var" + (index + 1));
    if (!match) match = headers.find((header) => key(header) === String(index + 1));
    if (!match) match = headers.find((header) => !used.has(header) && !/opt.?in|consent|media|image|video|document/i.test(header));
    if (match) {
      vars[variable] = match;
      used.add(match);
    }
  });

  const media = hasMedia
    ? headers.find((header) => /media|image|video|document|picture|asset|url/i.test(header) && !used.has(header))
    : undefined;
  if (media) used.add(media);
  const optIn = headers.find((header) => /opt.?in|consent|permission/i.test(header) && !used.has(header));
  return { phone, vars, media, optIn };
}
