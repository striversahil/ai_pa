// account-fields.ts — mandatory facts for every new Customer Master account.
// Shared by the manual create form and the enquiry account-opening request
// path: company, primary contact person, designation, phone and state; the
// location resolver still enforces district/city for a multi-region state.
import { cleanText, normalizePhone } from './parse';

export interface AccountMandatoryInput {
  companyName?: unknown;
  contactPerson?: unknown;
  designation?: unknown;
  phones?: unknown;
  phone?: unknown;
  state?: unknown;
}

export interface AccountMandatoryValue {
  companyName: string;
  contactPerson: string;
  designation: string;
  phones: string[];
  state: string;
}

export function validateAccountMandatory(
  input: AccountMandatoryInput,
): { ok: true; value: AccountMandatoryValue } | { ok: false; message: string } {
  const companyName = cleanText(input.companyName, 200);
  if (!companyName) return { ok: false, message: 'Company name is required' };

  const contactPerson = cleanText(input.contactPerson, 120);
  if (!contactPerson) return { ok: false, message: 'Contact person is required' };

  const designation = cleanText(input.designation, 80);
  if (!designation) return { ok: false, message: 'Designation is required' };

  const rawPhones = Array.isArray(input.phones)
    ? input.phones
    : input.phone !== undefined && input.phone !== null && String(input.phone).trim()
      ? [input.phone]
      : [];
  if (rawPhones.length === 0) return { ok: false, message: 'Phone number is required' };
  const phones = rawPhones.map(normalizePhone).filter(Boolean).slice(0, 20);
  const primaryDigits = String(phones[0] ?? '').replace(/\D/g, '');
  if (!phones.length || primaryDigits.length < 10) {
    return { ok: false, message: 'Enter a valid 10-digit phone number' };
  }

  const state = cleanText(input.state, 80);
  if (!state) return { ok: false, message: 'State is required' };

  return { ok: true, value: { companyName, contactPerson, designation, phones, state } };
}
