// numbering.ts — Sales Controller: the running enquiry-number series and the
// integration lead intake switch. ONE backend source
// (worker/routes/enquiries.ts); components go through here, never fetch
// (fe.raw_fetch_api ratchet).
import { api } from "@/api/client";

export type IntakeState = "on" | "off";

export type EnquiryNumberingDay = {
  day: string;
  counter: number;
  next: number;
  today: Array<{ id: string; dailyNo: number; source: string; createdAt: string }>;
  intake: IntakeState;
};

export const fetchEnquiryNumbering = () =>
  api.get<EnquiryNumberingDay>("/enquiries/numbering");

/** Point the day counter so the NEXT enquiry is stamped with `next`. */
export const setNextEnquiryNumber = (next: number) =>
  api.put<{ ok: true; day: string; next: number }>("/enquiries/numbering", { next });

/** Re-base today's running series: oldest row → `start`, then start+1… */
export const rebaseEnquiryNumbers = (start: number) =>
  api.post<{ ok: true; day: string; next: number; renumbered: number }>("/enquiries/numbering/rebase", { start });

/** Integration lead intake (manually created enquiries are never affected). */
export const setIntegrationIntake = (value: IntakeState) =>
  api.put<{ ok: true; intake: IntakeState }>("/enquiries/intake", { value });