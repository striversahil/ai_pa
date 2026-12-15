export const RATES: Record<string, Record<string, number>> = {
  IN: { MARKETING: 0.0125, UTILITY: 0.004, AUTHENTICATION: 0.004 },
  AE: { MARKETING: 0.0344, UTILITY: 0.0166, AUTHENTICATION: 0.0166 },
  SA: { MARKETING: 0.0328, UTILITY: 0.015, AUTHENTICATION: 0.015 },
  GB: { MARKETING: 0.0552, UTILITY: 0.0424, AUTHENTICATION: 0.0424 },
  US: { MARKETING: 0.025, UTILITY: 0.0125, AUTHENTICATION: 0.0125 },
  BR: { MARKETING: 0.0625, UTILITY: 0.0068, AUTHENTICATION: 0.0068 },
  MX: { MARKETING: 0.0436, UTILITY: 0.0118, AUTHENTICATION: 0.0118 },
  ID: { MARKETING: 0.0411, UTILITY: 0.0194, AUTHENTICATION: 0.0194 },
  DEFAULT: { MARKETING: 0.03, UTILITY: 0.015, AUTHENTICATION: 0.015 },
};

export function estimateCost(category: string, count: number, country = "IN"): number {
  const market = RATES[country] || RATES.DEFAULT;
  const rate = market[category] || market.MARKETING;
  return Math.round(rate * count * 10000) / 10000;
}
