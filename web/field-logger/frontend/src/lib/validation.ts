// validation.ts — phone mirror of field-reporting/requirement.ts.
// A visit with an active requirement needs the requirement text; without a
// requirement the next follow-up date is mandatory.
export function normaliseFollowUpDate(raw: unknown): string {
  const value = String(raw ?? "").trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  return Number.isNaN(Date.parse(value)) ? "" : value;
}

export function validateRequirementFollowUp(input: {
  requirement?: unknown;
  nextFollowUpAt?: unknown;
}): { ok: boolean; error: string; requirement: string; nextFollowUpAt: string } {
  const requirement = String(input?.requirement ?? "").trim().slice(0, 4000);
  const nextFollowUpAt = normaliseFollowUpDate(input?.nextFollowUpAt);
  if (requirement) return { ok: true, error: "", requirement, nextFollowUpAt };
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
