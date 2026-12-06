// countries.ts — frontend mirror of the backend Customer Master vocabulary.
//
// The JSON is byte-identical to
// founder-os_backend/src/modules/master-data/customer-countries.json (guard
// master-country enforces it), so the country dropdown, its dependent state
// suggestions and the server's resolver can never disagree.
import raw from "./customer-countries.json";

type CountryData = {
  countries: string[];
  stateCountries: Record<string, string>;
};

const DATA = raw as CountryData;

export const COUNTRIES: string[] = DATA.countries;
export const COUNTRY_CHOICES: string[] = [...DATA.countries, "Unknown"];

function titleCase(value: string): string {
  return value.split(" ").map((word) => {
    if (word.length <= 2 && word !== "uk") return word.toUpperCase();
    return word.charAt(0).toUpperCase() + word.slice(1);
  }).join(" ");
}

/** Suggestions for the dependent state/province input. The picker stays a
 *  text input: the source book carries spellings that are not in any one
 *  official list, and an editor must be able to correct them. */
export function stateOptionsForCountry(country: string): string[] {
  if (!country || country === "Unknown") return [];
  const seen = new Set<string>();
  for (const [state, mapped] of Object.entries(DATA.stateCountries)) {
    if (mapped !== country) continue;
    seen.add(titleCase(state));
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}
