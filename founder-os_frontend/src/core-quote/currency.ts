// core-quote/currency.ts — the printed currency of a quotation.
//
// The stored amounts never change: a template prints them in one currency.
// The worker only validates the CODE (types.ts#CURRENCY_CODES); symbol,
// grouping locale and the word form live here so preview and print agree.
import { CURRENCY_CODES } from "./types";

export interface CurrencyDef {
  code: string;
  symbol: string;
  name: string;
  /** Unit + subunit names used by the amount-in-words line. */
  unit: string;
  sub: string;
  locale: string;
}

const TABLE: Record<string, Omit<CurrencyDef, "code">> = {
  INR: { symbol: "\u20b9", name: "Indian Rupee", unit: "Rupees", sub: "Paise", locale: "en-IN" },
  USD: { symbol: "$", name: "US Dollar", unit: "US Dollars", sub: "Cents", locale: "en-US" },
  EUR: { symbol: "\u20ac", name: "Euro", unit: "Euros", sub: "Cents", locale: "en-US" },
  GBP: { symbol: "\u00a3", name: "Pound Sterling", unit: "Pounds", sub: "Pence", locale: "en-US" },
  AED: { symbol: "AED", name: "UAE Dirham", unit: "Dirhams", sub: "Fils", locale: "en-US" },
  SAR: { symbol: "SAR", name: "Saudi Riyal", unit: "Riyals", sub: "Halalas", locale: "en-US" },
  QAR: { symbol: "QAR", name: "Qatari Riyal", unit: "Riyals", sub: "Dirhams", locale: "en-US" },
  KWD: { symbol: "KWD", name: "Kuwaiti Dinar", unit: "Dinars", sub: "Fils", locale: "en-US" },
  OMR: { symbol: "OMR", name: "Omani Rial", unit: "Rials", sub: "Baisa", locale: "en-US" },
  SGD: { symbol: "S$", name: "Singapore Dollar", unit: "Singapore Dollars", sub: "Cents", locale: "en-US" },
  MYR: { symbol: "RM", name: "Malaysian Ringgit", unit: "Ringgit", sub: "Sen", locale: "en-US" },
  THB: { symbol: "\u0e3f", name: "Thai Baht", unit: "Baht", sub: "Satang", locale: "en-US" },
  AUD: { symbol: "A$", name: "Australian Dollar", unit: "Australian Dollars", sub: "Cents", locale: "en-US" },
  NZD: { symbol: "NZ$", name: "New Zealand Dollar", unit: "New Zealand Dollars", sub: "Cents", locale: "en-US" },
  CAD: { symbol: "C$", name: "Canadian Dollar", unit: "Canadian Dollars", sub: "Cents", locale: "en-US" },
  CHF: { symbol: "CHF", name: "Swiss Franc", unit: "Francs", sub: "Rappen", locale: "en-US" },
  JPY: { symbol: "\u00a5", name: "Japanese Yen", unit: "Yen", sub: "Sen", locale: "en-US" },
  CNY: { symbol: "CN\u00a5", name: "Chinese Yuan", unit: "Yuan", sub: "Fen", locale: "en-US" },
  ZAR: { symbol: "R", name: "South African Rand", unit: "Rand", sub: "Cents", locale: "en-US" },
  KES: { symbol: "KSh", name: "Kenyan Shilling", unit: "Shillings", sub: "Cents", locale: "en-US" },
  NGN: { symbol: "\u20a6", name: "Nigerian Naira", unit: "Naira", sub: "Kobo", locale: "en-US" },
  BDT: { symbol: "\u09f3", name: "Bangladeshi Taka", unit: "Taka", sub: "Paisa", locale: "en-US" },
  LKR: { symbol: "Rs", name: "Sri Lankan Rupee", unit: "Rupees", sub: "Cents", locale: "en-US" },
  NPR: { symbol: "Rs", name: "Nepalese Rupee", unit: "Rupees", sub: "Paisa", locale: "en-US" },
};

const FALLBACK: Omit<CurrencyDef, "code"> = { symbol: "", name: "", unit: "", sub: "", locale: "en-US" };

export const CURRENCIES: CurrencyDef[] = CURRENCY_CODES.map((code) => ({ code, ...(TABLE[code] ?? FALLBACK) }));

export function currencyDef(code: string): CurrencyDef {
  const key = String(code || "INR").toUpperCase();
  return CURRENCIES.find((c) => c.code === key) ?? CURRENCIES[0];
}

/** 1234.5 → "1,234.50" in the currency's own grouping (no symbol). */
export function money(n: number, code = "INR"): string {
  const v = Number(n) || 0;
  return v.toLocaleString(currencyDef(code).locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** The printed amount: symbol on the side the template asks for. */
export function formatMoney(n: number, code: string, before: boolean): string {
  const def = currencyDef(code);
  const amount = money(n, code);
  const mark = def.symbol || def.code;
  return before ? `${mark} ${amount}` : `${amount} ${mark}`;
}