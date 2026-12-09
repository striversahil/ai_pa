// core-quote/words.ts — Indian-numbering amount in words for the PDF/template
// totals block (pure; guard core-quote-template-builder).
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function below100(n: number): string {
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
}

function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", rest ? below100(rest) : ""].filter(Boolean).join(" ");
}

function indianWords(n: number): string {
  if (n <= 0) return "Zero";
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const rest = n % 1000;
  return [
    crore ? `${indianWords(crore)} Crore` : "",
    lakh ? `${below1000(lakh)} Lakh` : "",
    thousand ? `${below1000(thousand)} Thousand` : "",
    rest ? below1000(rest) : "",
  ].filter(Boolean).join(" ");
}

/** 1234.5 → "Rupees One Thousand Two Hundred Thirty Four and Fifty Paise Only". */
export function amountInWords(amount: number): string {
  const safe = Math.max(0, Math.round((Number(amount) || 0) * 100) / 100);
  const rupees = Math.floor(safe);
  const paise = Math.round((safe - rupees) * 100);
  const parts = [`Rupees ${indianWords(rupees)}`];
  if (paise) parts.push(`and ${below100(paise)} Paise`);
  return `${parts.join(" ")} Only`;
}