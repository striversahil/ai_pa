export type ScheduleKind =
  | "whatsapp.message"
  | "whatsapp.campaign.action"
  | "email.campaign.action"
  | "ads.status"
  | "ads.hierarchy.status";

export type ScheduleStatus =
  | "SCHEDULED"
  | "RUNNING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED"
  | "PAUSED";

export interface RecurrenceRule {
  frequency: "daily" | "weekly" | "monthly";
  interval: number;
  time: string;
  weekdays?: number[];
  dayOfMonth?: number;
}

export interface ScheduleRecord {
  id: string;
  name: string;
  kind: ScheduleKind;
  target_id: string | null;
  payload: Record<string, unknown>;
  schedule_type: "once" | "recurring";
  next_run_at: string | null;
  timezone: string;
  recurrence: RecurrenceRule | null;
  status: ScheduleStatus;
  attempts: number;
  last_error: string | null;
  last_run_at: string | null;
  completed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ScheduleRunRecord {
  id: string;
  schedule_id: string;
  run_at: string;
  started_at: string | null;
  finished_at: string | null;
  status: "RUNNING" | "SUCCESS" | "FAILED";
  result: Record<string, unknown>;
  error: string | null;
  created_at: string;
}

export class ScheduleError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 400, code = "INVALID_SCHEDULE") {
    super(message);
    this.name = "ScheduleError";
    this.status = status;
    this.code = code;
  }
}
