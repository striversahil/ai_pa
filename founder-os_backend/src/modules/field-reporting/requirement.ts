// requirement.ts — one shared Requirement / Next follow-up rule.
//
// Mirror: web/field-logger/frontend/src/lib/validation.ts (same message and
// semantics). A visit with an active requirement needs the requirement text;
// a visit without a requirement needs a valid next follow-up date.
export interface RequirementCheck {
  ok: boolean;
  error: string;
  requirement: string;
  nextFollowUpAt: string;
}

export function normaliseFollowUpDate(raw: unknown): string {
  const value = String(raw ?? "").trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  return Number.isNaN(Date.parse(value)) ? "" : value;
}

export function validateRequirementFollowUp(input: {
  requirement?: unknown;
  nextFollowUpAt?: unknown;
}): RequirementCheck {
  const requirement = String(input?.requirement ?? "").trim().slice(0, 4000);
  const nextFollowUpAt = normaliseFollowUpDate(input?.nextFollowUpAt);
  if (requirement) {
    return { ok: true, error: "", requirement, nextFollowUpAt };
  }
  if (!nextFollowUpAt) {
    return {
      ok: false,
      error: "Next follow-up date is required when there is no active requirement",
      requirement: "",
      nextFollowUpAt: "",
    };
  }
  return { ok: true, error: "", requirement: "", nextFollowUpAt };
}
