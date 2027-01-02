// Frontend mirror of founder-os_backend/src/automations/human-resources/types.ts.
// Keep field names and enum values identical to the backend payload.

export type TaskStatus = "pending" | "in_progress" | "done";
export type TaskPriority = "low" | "normal" | "high" | "urgent";
/** hr = delegated by HR; self = created by the employee. */
export type TaskOrigin = "hr" | "self" | "peer";
export type ExpenseType = "fixed" | "variable" | "field_staff";
export type PaymentMode = "cash" | "upi" | "bank" | "card" | "other";

export const EMPLOYMENT_TYPES = ["full_time", "part_time", "contract", "intern"] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];
export const EMPLOYMENT_TYPE_LABEL: Record<EmploymentType, string> = {
  full_time: "Full time",
  part_time: "Part time",
  contract: "Contract",
  intern: "Intern",
};

// Mirror: founder-os_backend/src/automations/human-resources/types.ts.
// A holiday is never an attendance status (HR decides it in the calendar);
// "late" is derived from the shift window, "short_leave" is a part-day leave.
export const ATTENDANCE_STATUSES = ["present", "late", "half_day", "short_leave", "absent"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
export const ATTENDANCE_STATUS_LABEL: Record<AttendanceStatus, string> = {
  present: "Present",
  late: "Late",
  half_day: "Half day",
  short_leave: "Short leave",
  absent: "Absent",
};

// Built-in codes seeded by migration 0283; the live list (names, paid default,
// active/archive, order) is owned by HR Controller → GET /api/human-resources/leave-types.
export const LEAVE_TYPES = ["casual", "sick", "earned", "unpaid", "other"] as const;
export type LeaveType = string;
export const LEAVE_TYPE_LABEL: Record<string, string> = {
  casual: "Casual",
  sick: "Sick",
  earned: "Earned",
  unpaid: "Unpaid",
  other: "Other",
};

/** HR Controller leave type (mirror: backend leave-types.ts leaveTypeJson). */
export interface HrLeaveType {
  id: string;
  code: string;
  name: string;
  paidDefault: boolean;
  active: boolean;
  order: number;
  createdAt?: string | null;
  updatedAt?: string | null;
}

/** One plain-until-extended allowance metric: 2 allowed + 1 extra renders "2 + 1". */
export interface HrMetricSplit {
  taken: number;
  allowed: number;
  extra: number;
}

export interface HrLeaveUsageRow {
  leaveType: string;
  taken: number;
  allowed: number;
  extra: number;
  paidTaken: number;
  unpaidTaken: number;
  allowance: {
    paid: boolean; period: PolicyPeriod; paidDays: number; maxDays: number; cap: number;
  } | null;
}

export interface HrAttendanceSummaryRangeRow {
  member: HrMember & { active: boolean; photoUrl?: string | null };
  shift: HrShift | null;
  present: number;
  late: HrMetricSplit;
  shortLeave: HrMetricSplit;
  halfDay: number;
  absent: number;
  holiday: number;
  notMarked: number;
  notMarkedDates: string[];
  leave: HrLeaveUsageRow[];
  leaveDays: number;
  hours: number;
  fullPunchedDays: number;
  avgHours: number;
  marked: number;
}

export interface HrAttendanceSummaryRange {
  from: string;
  to: string;
  today: string;
  policy: HrPolicy;
  leaveTypes: HrLeaveType[];
  rows: HrAttendanceSummaryRangeRow[];
}

export interface HrLeaveAllowancePreview {
  hasAllowance: boolean;
  allowance: {
    leaveType: string; paid: boolean; period: PolicyPeriod;
    paidDaysPerPeriod: number; maxDaysPerPeriod: number; excess: PolicyLeaveExcess;
  } | null;
  days: number;
  paidDays: number;
  unpaidDays: number;
  usedPaid: number;
  usedTotal: number;
  blocked: boolean;
  message: string | null;
}

export interface HrPolicyResyncRow {
  id: string;
  memberId: string;
  memberName: string;
  /** Original/legal name — HR dashboard only; other surfaces use memberName. */
  memberLegalName?: string;
  leaveType: string;
  leaveTypeName: string;
  startDate: string;
  endDate: string;
  days: number;
  durationType: LeaveDuration;
  currentPaidDays: number | null;
  nextPaidDays: number | null;
  changed: boolean;
  note: string | null;
  allowanceLabel: string | null;
}

export interface HrPolicyResyncPreview {
  month: string;
  from: string;
  to: string;
  rows: HrPolicyResyncRow[];
  summary: { total: number; changed: number };
  applied?: number;
}

/** How much of a working day a leave takes (mirrors the backend enum). */
export const LEAVE_DURATIONS = ["full_day", "half_day", "short"] as const;
export type LeaveDuration = (typeof LEAVE_DURATIONS)[number];
export const LEAVE_DURATION_LABEL: Record<LeaveDuration, string> = {
  full_day: "Full day",
  half_day: "Half day",
  short: "Short leave",
};

/** Employee application lifecycle (migration 0153). */
export const LEAVE_STATUSES = ["pending", "approved", "rejected"] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];
export const LEAVE_STATUS_LABEL: Record<LeaveStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
};

export const COMPONENT_TYPES = ["earning", "deduction"] as const;
export type ComponentType = (typeof COMPONENT_TYPES)[number];
export const COMPONENT_CALC_TYPES = ["fixed", "percent_basic", "percent_gross", "formula", "balance"] as const;
export type ComponentCalcType = (typeof COMPONENT_CALC_TYPES)[number];
export const SALARY_INPUT_MODES = ["gross", "basic"] as const;
export type SalaryInputMode = (typeof SALARY_INPUT_MODES)[number];

export type PayrollStatus = "draft" | "finalized" | "paid";

export const TASK_STATUSES: TaskStatus[] = ["pending", "in_progress", "done"];
export const TASK_PRIORITIES: TaskPriority[] = ["low", "normal", "high", "urgent"];
export const EXPENSE_TYPES: ExpenseType[] = ["fixed", "variable", "field_staff"];
export const PAYMENT_MODES: PaymentMode[] = ["cash", "upi", "bank", "card", "other"];

export const STATUS_LABEL: Record<TaskStatus, string> = {
  pending: "Pending",
  in_progress: "In progress",
  done: "Done",
};

export const PRIORITY_LABEL: Record<TaskPriority, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
  urgent: "Urgent",
};

export const EXPENSE_TYPE_LABEL: Record<ExpenseType, string> = {
  fixed: "Fixed",
  variable: "Variable",
  field_staff: "Field Staff",
};

export const PAYMENT_MODE_LABEL: Record<PaymentMode, string> = {
  cash: "Cash",
  upi: "UPI",
  bank: "Bank",
  card: "Card",
  other: "Other",
};

export interface HrSelf {
  selfId: string;
  selfName: string;
  /** Original/legal name for the HR dashboard header (other surfaces use selfName). */
  legalName?: string;
  designation: string | null;
}

export type DisplayNameMode = 'legal' | 'character' | 'designation';

export interface HrMember {
  id: string;
  name: string;
  /** Dashboard label — the HR display choice (legal/character/designation). */
  displayName?: string;
  /** Dashboard display choice (mig 0240). */
  displayNameMode?: DisplayNameMode;
  characterName?: string | null;
  useCharacterName?: boolean;
  designation: string | null;
  order: number;
  department?: string | null;
  employeeCode?: string | null;
  photoUrl?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface HrSalaryComponent {
  id?: string;
  name: string;
  componentType: ComponentType;
  calcType: ComponentCalcType;
  value: number;
  formula?: string | null;
  code?: string | null;
  cap?: number | null;
  floor?: number | null;
  templateId?: string | null;
  deleted?: boolean;
  isBasic: boolean;
  order?: number;
}

export interface HrSalaryTemplateComponent extends HrSalaryComponent {
  id: string;
}

export interface HrSalaryTemplate {
  id: string;
  name: string;
  description: string | null;
  inputMode: SalaryInputMode;
  isDefault: boolean;
  employeeCount: number;
  components: HrSalaryTemplateComponent[];
  createdAt: string | null;
  updatedAt: string | null;
}

export interface HrSalaryPreview {
  earnings: { name: string; code: string | null; amount: number }[];
  deductions: { name: string; code: string | null; amount: number }[];
  basic: number;
  gross: number;
  deductionTotal: number;
  netPay: number;
  inputMode: SalaryInputMode;
  inputAmount: number;
  targetGross: number | null;
}

export interface HrEmployee extends HrMember {
  employeeCode: string | null;
  email: string | null;
  /** Platform login for the delegation board (falls back to `email`). */
  loginEmail: string | null;
  phone: string | null;
  department: string | null;
  photoUrl: string | null;
  joiningDate: string | null;
  exitDate: string | null;
  employmentType: EmploymentType;
  /** Assigned shift; null = the employment-type default shift. */
  shiftId: string | null;
  active: boolean;
  dateOfBirth: string | null;
  address: string | null;
  emergencyContactName: string | null;
  /** Shown as "Personal Email" in the UI (column name is historical). */
  emergencyContactPhone: string | null;
  personalPhone: string | null;
  pan: string | null;
  aadhaarLast4: string | null;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  pfNumber: string | null;
  esiNumber: string | null;
  notes: string | null;
  deleted: boolean;
  createdAt: string | null;
  // Salary fields are no longer returned while payroll is inactive (the API
  // omits them). Kept optional so the dormant salary editor components compile.
  grossSalary?: number;
  salaryTemplateId?: string | null;
  salaryInputMode?: SalaryInputMode | null;
  salaryInputAmount?: number | null;
  salaryTemplateAppliedAt?: string | null;
  salaryTemplate?: { id: string; name: string; inputMode: SalaryInputMode; updatedAt: string | null } | null;
  salaryTemplateOutdated?: boolean;
  basicSalary?: number;
  salaryComponents?: HrSalaryComponent[];
  earnings?: { name: string; amount: number }[];
  deductions?: { name: string; amount: number }[];
}

/** A shift HR defined (GET /api/human-resources/shifts). */
export interface HrShift {
  id: string;
  name: string;
  /** null = company default; otherwise the employment type it fits. */
  employmentType: EmploymentType | null;
  /** HH:mm IST. */
  startTime: string;
  /** HH:mm IST; an end at or before the start is an overnight shift. */
  endTime: string;
  graceMinutes: number;
  active: boolean;
  order: number;
}

export interface HrAttendanceRecord {
  id: string;
  memberId: string;
  date: string;
  /** Device punch only — frozen from HR edits (mig 0265). */
  inTime: string | null;
  outTime: string | null;
  status: AttendanceStatus;
  notes: string | null;
  /** HR override (only exists together with adjustRemark). */
  overrideStatus?: AttendanceStatus | null;
  adjustRemark?: string | null;
  adjustedBy?: string | null;
  updatedAt: string | null;
  /** Minutes past shift start + grace (0 = on time, null = nothing to compare). */
  lateMinutes?: number | null;
  /** Minutes before shift end (0 = full shift). */
  earlyMinutes?: number | null;
  /** Punch-derived base status before override/leave/penalty. */
  autoStatus?: AttendanceStatus | null;
  /** status after shift + policy + leave + override. */
  effectiveStatus?: AttendanceStatus | null;
  /** Reporting hours when both in and out times are recorded (else null). */
  hours?: number | null;
}

/** One verified punch from a paired phone (mirror of the backend `punchJson`). */
export interface PunchEvidence {
  id: string;
  kind: "in" | "out";
  distanceM: number;
  accuracyM: number;
  capturedAt: string;
  deviceId: string | null;
}

export interface HrAttendanceRow {
  member: HrMember & { active: boolean };
  /** The expected window for this employee (own shift, else the type default). */
  shift: HrShift | null;
  attendance: HrAttendanceRecord | null;
  /** Effective day status (leave > override > punch/policy > legacy). */
  effectiveStatus?: AttendanceStatus | null;
  /** Phone evidence for the day (QR + GPS punch); null entries when unused. */
  punches?: { in: PunchEvidence | null; out: PunchEvidence | null } | null;
  leave: {
    id: string; leaveType: LeaveType; paid: boolean; startDate: string; endDate: string; reason: string | null;
    durationType?: LeaveDuration; fromTime?: string | null; toTime?: string | null;
  } | null;
  holiday: { id: string; name: string } | null;
}

export interface HrAttendanceDay {
  date: string;
  holiday: { id: string; name: string } | null;
  leaveTypes?: HrLeaveType[];
  rows: HrAttendanceRow[];
  summary: { total: number; marked: number; present: number; late?: number; halfDay: number; shortLeave?: number; absent: number; leave: number; holiday?: number };
}

export interface HrAttendanceSummaryRow {
  member: HrMember & { active: boolean };
  present: number;
  /** Present after grace (already included in `present`). */
  late?: number;
  halfDay: number;
  shortLeave?: number;
  absent: number;
  /** Calendar holidays in the month (never attendance rows). */
  holiday: number;
  leaveDays: number;
  hours: number;
  marked: number;
}

export interface HrLeave {
  id: string;
  memberId: string;
  memberName: string | null;
  /** Original/legal name — HR dashboard only; other surfaces use memberName. */
  memberLegalName?: string | null;
  leaveType: LeaveType;
  paid: boolean;
  /** Paid portion of `days` from the policy allowance (null = legacy `paid`). */
  paidDays?: number | null;
  startDate: string;
  endDate: string;
  days: number;
  reason: string | null;
  /** Application lifecycle (backend migration 0153). HR-recorded rows are
   *  already `approved`, so old payloads stay valid. */
  status?: LeaveStatus;
  durationType?: LeaveDuration;
  requestedBy?: string | null;
  requestedByLegalName?: string | null;
  fromTime?: string | null;
  toTime?: string | null;
  decidedBy?: string | null;
  decidedByLegalName?: string | null;
  decidedAt?: string | null;
  decisionNote?: string | null;
  updatedAt?: string | null;
  createdAt: string | null;
}

/** GET /api/leave/mine — the employee's own application history. */
export interface HrMyLeave {
  linked: boolean;
  self: {
    id: string;
    name: string;
    designation: string | null;
    matchedBy: string | null;
  } | null;
  requests: HrLeave[];
  leaveTypes?: HrLeaveType[];
}

export type HrHolidayKind = "single" | "range" | "weekday";

/** mirror: founder-os_backend/src/automations/human-resources/holidays-parse.ts */
export interface HrHoliday {
  id: string;
  kind: HrHolidayKind;
  /** Single-date pointer; null for range/weekday rules. */
  date: string | null;
  startDate: string;
  endDate: string;
  /** 0 = Sunday … 6 = Saturday; null unless kind="weekday". */
  weekday: number | null;
  /** Server-rendered one-line description ("2026-12-25", "… → …", "Every Monday"). */
  label: string;
  name: string;
}

export interface HrPayrollLine {
  name: string;
  amount: number;
}

export interface HrSalarySlip {
  id: string;
  memberId: string;
  month: string;
  status: PayrollStatus;
  employee: { id?: string; name: string; displayName?: string; employeeCode?: string | null; designation?: string | null; department?: string | null; joiningDate?: string | null; photoUrl?: string | null };
  employeeName: string;
  employeeDisplayName?: string;
  employeeCode: string | null;
  designation: string | null;
  department: string | null;
  workingDays: number;
  eligibleDays: number;
  payableDays: number;
  presentDays: number;
  halfDays: number;
  absentDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  holidayDays: number;
  unmarkedDays: number;
  perDay: number;
  monthlyGross: number;
  earnedGross: number;
  absenceDeduction: number;
  componentDeductions: number;
  manualDeductions: number;
  totalDeductions: number;
  netPay: number;
  earnings: HrPayrollLine[];
  deductions: HrPayrollLine[];
  fullMonthlyGross: number;
  notes: string | null;
  finalizedAt: string | null;
  paidAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface HrPayrollEmployee {
  id: string;
  name: string;
  displayName?: string;
  employeeCode: string | null;
  designation: string | null;
  department: string | null;
  photoUrl: string | null;
  active: boolean;
  joiningDate: string | null;
  exitDate: string | null;
  hasSalary: boolean;
  grossSalary: number;
}

export interface HrPayrollData {
  month: string;
  slips: HrSalarySlip[];
  employees: HrPayrollEmployee[];
  summary: {
    employeeCount: number; slipCount: number; draftCount: number;
    finalizedCount: number; paidCount: number; totalNet: number; totalDeductions: number;
  };
}

export interface HrTask {
  id: string;
  title: string;
  description: string | null;
  assignedToId: string | null;
  assignedToName: string | null;
  /** Original/legal name — HR dashboard only; other surfaces use assignedToName. */
  assignedToLegalName?: string | null;
  assignedToDesignation: string | null;
  dueDate: string | null;
  dueTime: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  remark: string | null;
  /** hr = delegated by HR; self = the employee created it. */
  origin?: TaskOrigin;
  createdByMemberId?: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  overdue: boolean;
  /** When the task was last completed (latest done journal row, ISO). */
  completedAt?: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface HrExpense {
  id: string;
  title: string;
  expenseType: ExpenseType;
  categoryId: string | null;
  category: string | null;
  amount: number;
  expenseDate: string | null;
  expenseMonth: string | null;
  paymentMode: PaymentMode | null;
  notes: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface HrExpenseSummary {
  fixedTotal: number;
  variableTotal: number;
  fieldStaffTotal: number;
  total: number;
  fixedCount: number;
  variableCount: number;
  fieldStaffCount: number;
}

/** One funding top-up HR received (office fund ledger). */
export interface HrFundTxn {
  id: string;
  title: string;
  amount: number;
  txnDate: string | null;
  notes: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface HrFundSummary {
  topupTotal: number;
  officeTotal: number;
  balance: number;
  topupCount: number;
}

export type InventoryTxnType = "opening" | "purchase" | "consumption" | "adjustment";
export type InventoryMoveType = "purchase" | "consumption" | "adjustment";

export const INVENTORY_MOVE_LABEL: Record<InventoryMoveType, string> = {
  purchase: "Stock in",
  consumption: "Use",
  adjustment: "Adjust",
};

export const INVENTORY_TXN_LABEL: Record<InventoryTxnType, string> = {
  opening: "Opening",
  purchase: "Stock in",
  consumption: "Used",
  adjustment: "Adjustment",
};

export interface HrInventoryItem {
  id: string;
  name: string;
  category: string | null;
  categoryId: string | null;
  unit: string;
  reorderLevel: number;
  unitCost: number | null;
  notes: string | null;
  order: number;
  currentQty: number;
  purchasedThisMonth: number;
  consumedThisMonth: number;
  movementCount: number;
  lastMovementAt: string | null;
  stockValue: number | null;
  lowStock: boolean;
  outOfStock: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface HrInventoryTxn {
  id: string;
  itemId: string;
  txnType: InventoryTxnType;
  quantity: number;
  txnDate: string | null;
  txnMonth: string | null;
  notes: string | null;
  expenseId: string | null;
  createdBy: string | null;
  createdAt: string | null;
}

export interface HrInventorySummary {
  itemCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  movementCount: number;
  stockValue: number;
}

/** One column of the inventory board — a category with its own roll-up. */
export interface HrInventoryCategory extends HrInventorySummary {
  id: string;
  name: string;
  order: number;
  active: boolean;
  isBoard: boolean;
}

export interface HrInventorySnapshot {
  month: string;
  items: HrInventoryItem[];
  categories: HrInventoryCategory[];
  summary: HrInventorySummary;
}

// ── Hiring kit (any number of JD / SOP / questionnaire PDFs per position) ───
export const HIRING_DOC_KINDS = ["jd", "sop", "questionnaire"] as const;
export type HiringDocKind = (typeof HIRING_DOC_KINDS)[number];
export const HIRING_DOC_LABEL: Record<HiringDocKind, string> = {
  jd: "Job description",
  sop: "SOP",
  questionnaire: "Questionnaire",
};

/** One editable markdown document per kind (null = never written or cleared). */
export interface HrHiringDoc {
  id: string;
  kind: HiringDocKind;
  content: string;
  updatedBy: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface HrPositionDoc {
  id: string;
  kind: HiringDocKind;
  title: string;
  fileName: string;
  mime: string;
  size: number;
  uploadedBy: string;
  createdAt: string | null;
  updatedAt: string | null;
  /** Auth-gated inline PDF URL (`/api/human-resources/position-docs/:id/file`). */
  url: string;
}

export interface HrHiringPosition {
  id: string;
  name: string;
  /** One http(s) walkthrough recording; null until HR pastes one. */
  videoUrl: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  /** Exactly one editable markdown document per kind (null = not written). */
  docs: Record<HiringDocKind, HrHiringDoc | null>;
  /** Legacy PDF uploads (read-only; drained by the PDF→markdown backfill). */
  legacyPdfs: Record<HiringDocKind, HrPositionDoc[]>;
}

// ── Leave & attendance policy (migration 0188, extended 0265) ───────────────
// Mirror: founder-os_backend/src/automations/human-resources/policy-parse.ts.
export const POLICY_LATE_ACTIONS = ["half_day", "full_day", "warn"] as const;
export const POLICY_APPLY_TO = ["once", "each"] as const;
export const POLICY_LEAVE_EXCESS = ["unpaid", "block"] as const;
export const POLICY_SHORT_EXCESS = ["unpaid_half_day", "warn"] as const;
export const POLICY_PERIODS = ["month", "year"] as const;
export const POLICY_LATE_DURATION_ACTIONS = ["late", "half_day"] as const;
export type PolicyLateAction = (typeof POLICY_LATE_ACTIONS)[number];
export type PolicyApplyTo = (typeof POLICY_APPLY_TO)[number];
export type PolicyLeaveExcess = (typeof POLICY_LEAVE_EXCESS)[number];
export type PolicyShortExcess = (typeof POLICY_SHORT_EXCESS)[number];
export type PolicyPeriod = (typeof POLICY_PERIODS)[number];
export type PolicyLateDurationAction = (typeof POLICY_LATE_DURATION_ACTIONS)[number];

export interface HrPolicyLateRule {
  allowedLates: number;
  /** Allowance window — month or year. */
  period: PolicyPeriod;
  /** How long a late arrival may last before it converts (0 = no cap). */
  maxLateMinutes: number;
  beyondDurationAction: PolicyLateDurationAction;
  action: PolicyLateAction;
  applyTo: PolicyApplyTo;
  employmentType: EmploymentType | null;
}

export interface HrPolicyLeaveAllowance {
  leaveType: LeaveType; // Controller code
  paid: boolean;
  period: PolicyPeriod;
  paidDaysPerPeriod: number;
  /** 0 = no total cap. */
  maxDaysPerPeriod: number;
  excess: PolicyLeaveExcess;
  employmentType: EmploymentType | null;
}

export interface HrPolicyShortLeave {
  maxPerPeriod: number;
  period: PolicyPeriod;
  excess: PolicyShortExcess;
  employmentType: EmploymentType | null;
}

export interface HrPolicy {
  lateRule: HrPolicyLateRule;
  leaveAllowances: HrPolicyLeaveAllowance[];
  shortLeave: HrPolicyShortLeave;
}

export interface HrPolicyPdf {
  fileName: string;
  size: number;
  uploadedBy: string;
  uploadedAt: string | null;
  url: string;
}

export interface HrPolicyPayload {
  policy: HrPolicy;
  updatedAt: string | null;
  updatedBy: string | null;
  pdf?: HrPolicyPdf | null;
}

// ── Utility (contact details + daily cleaning checklist) ────────────────────

export interface HrUtilityContact {
  id: string;
  name: string;
  purpose: string;
  phone: string;
  order: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface HrCleaningTask {
  id: string;
  title: string;
  description: string;
  order: number;
  active: boolean;
  done: boolean;
  markedBy: string | null;
  markedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface HrCleaningBoard {
  date: string;
  tasks: HrCleaningTask[];
  summary: { total: number; done: number };
}

// ── Employee performance + delegation view (employee card) ──────────────────

export interface HrPerformanceDelegation {
  id: string;
  title: string;
  description: string | null;
  origin: TaskOrigin;
  fromMemberId: string | null;
  fromName: string;
  fromLegalName?: string;
  toMemberId: string | null;
  toName: string;
  toLegalName?: string;
  dueDate: string | null;
  dueTime: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  overdue: boolean;
  latestRemark: string | null;
  latestAt: string | null;
  latestAuthor: string | null;
  latestAuthorLegal?: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface HrEmployeePerformance {
  month: string;
  member: {
    id: string; name: string; displayName: string;
    designation: string | null; department: string | null; employeeCode: string | null;
    photoUrl: string | null; joiningDate: string | null; exitDate: string | null;
    employmentType: string | null; shiftId: string | null; active: boolean;
  };
  attendance: {
    present: number; late: number; halfDay: number; shortLeave: number; absent: number;
    leaveDays: number; holiday: number; hours: number; marked: number;
  };
  leaveTypes?: HrLeaveType[];
  leaves: Array<{
    id: string; leaveType: LeaveType; paid: boolean; paidDays: number | null;
    startDate: string; endDate: string; days: number; durationType: LeaveDuration;
    status: LeaveStatus; reason: string | null;
  }>;
  tasks: {
    total: number; open: number; done: number; overdue: number;
    doneOnTime: number; doneLate: number; completionRate: number; updates: number;
  };
  delegations: HrPerformanceDelegation[];
}

export interface HrDashboardData {
  meta: {
    today: string;
    month: string;
    self: HrSelf | null;
    isAdmin: boolean;
    canManage: boolean;
    unmatched: boolean;
    counts: { overdue: number; today: number; upcoming: number; open: number; completed: number };
  };
  roster: HrMember[];
  employees: { activeCount: number; inactiveCount: number; totalCount: number };
  tasks: {
    overdue: HrTask[];
    today: HrTask[];
    upcoming: HrTask[];
    completed: HrTask[];
  };
  expenses: {
    month: string;
    fixed: HrExpense[];
    variable: HrExpense[];
    fieldStaff: HrExpense[];
    /** Complete ledger (all months, date-desc). Optional for cached older payloads. */
    all?: HrExpense[];
    summary: HrExpenseSummary;
  };
  fund: {
    topups: HrFundTxn[];
    summary: HrFundSummary;
  };
  inventory: HrInventorySnapshot;
  /** Leave applications waiting for an HR decision — the tab badge. Empty for
   *  a self-scoped viewer (staff never see each other's leave). */
  leaves: { pendingCount: number; pending: HrLeave[] };
}

// ── Delegation board (employee self-service) ────────────────────────────────
// Payload of GET /api/delegation/board — mirrors
// founder-os_backend/src/automations/human-resources/delegation.ts.

export type DelegationMatch = "loginEmail" | "email" | "name" | "as" | null;

/** One append-only journal row: a remark or a status change on a task. */
export interface HrTaskLog {
  id: string;
  taskId?: string;
  logDate: string;
  kind: "remark" | "status";
  status: TaskStatus | null;
  remark: string | null;
  authorName: string | null;
  /** Original/legal name — HR dashboard only; other surfaces use authorName. */
  authorLegalName?: string | null;
  createdAt: string | null;
}

/** A task as the delegation board returns it (task + inline recent journal). */
export interface HrDelegationTask extends HrTask {
  origin: TaskOrigin;
  createdByMemberId: string | null;
  recentLogs: HrTaskLog[];
  /** Still open and due, with no journal entry today. */
  needsUpdate: boolean;
}

export interface HrDelegationMember {
  id: string;
  name: string;
  displayName?: string;
  designation: string | null;
  department: string | null;
  employeeCode: string | null;
  photoUrl: string | null;
  order: number;
  email?: string | null;
  loginEmail?: string | null;
  /** This roster member's email matches a platform login. */
  linked?: boolean;
  matchedBy?: DelegationMatch;
}

export interface HrDelegationCounts {
  overdue: number;
  today: number;
  upcoming: number;
  doneToday: number;
  open: number;
}

/** Manager-only: one row per team member for the selected day. */
export interface HrDelegationTeamRow {
  memberId: string;
  name: string;
  displayName?: string;
  designation: string | null;
  photoUrl: string | null;
  open: number;
  dueOnDate: number;
  overdue: number;
  doneOnDate: number;
  updates: number;
  lastUpdateAt: string | null;
}

/** Manager-only: one journal entry from the day's activity feed. */
export interface HrDelegationActivity {
  id: string;
  taskId: string;
  taskTitle: string;
  memberId: string | null;
  memberName: string;
  kind: "remark" | "status";
  status: TaskStatus | null;
  remark: string | null;
  authorName: string | null;
  logDate: string;
  createdAt: string | null;
}

export interface HrDelegationBoard {
  meta: {
    date: string;
    today: string;
    isManager: boolean;
    /** The signed-in user is linked to a roster member. */
    linked: boolean;
    self: (HrSelf & { matchedBy?: DelegationMatch; email?: string | null; loginEmail?: string | null }) | null;
    counts: HrDelegationCounts;
  };
  tasks: HrDelegationTask[];
  /** Manager-only extras. */
  roster?: HrDelegationMember[];
  team?: HrDelegationTeamRow[];
  activity?: HrDelegationActivity[];
  logins?: HrDelegationMember[];
}
