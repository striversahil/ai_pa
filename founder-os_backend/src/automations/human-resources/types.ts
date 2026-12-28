export const TASK_STATUSES = ['pending', 'in_progress', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const EXPENSE_TYPES = ['fixed', 'variable', 'field_staff'] as const;
export type ExpenseType = (typeof EXPENSE_TYPES)[number];

export const PAYMENT_MODES = ['cash', 'upi', 'bank', 'card', 'other'] as const;

export const INVENTORY_TXN_TYPES = ['opening', 'purchase', 'consumption', 'adjustment'] as const;
export type InventoryTxnType = (typeof INVENTORY_TXN_TYPES)[number];

export const INVENTORY_MOVE_TYPES = ['purchase', 'consumption', 'adjustment'] as const;
export type InventoryMoveType = (typeof INVENTORY_MOVE_TYPES)[number];

export interface HrSelf {
  selfId: string;
  selfName: string;
  designation: string | null;
  /** How the login was matched to the roster (email/loginEmail/name/as). */
  matchedBy?: 'loginEmail' | 'email' | 'name' | 'as';
}

export interface HrScope {
  scope: HrSelf | null;
  isAdmin: boolean;
}

export interface TaskInput {
  title: string;
  description: string | null;
  assignedToId: string | null;
  dueDate: string;
  dueTime: string | null;
  priority: TaskPriority;
}

export interface TaskPatch {
  title?: string;
  description?: string | null;
  assignedToId?: string | null;
  dueDate?: string;
  dueTime?: string | null;
  priority?: TaskPriority;
  status?: TaskStatus;
  remark?: string | null;
}

export interface ExpenseInput {
  title: string;
  expenseType: ExpenseType;
  category: string | null;
  categoryId: string | null;
  amount: number;
  expenseDate: string;
  expenseMonth: string;
  paymentMode: string | null;
  notes: string | null;
}

export interface MemberInput {
  name: string;
  email: string | null;
  /** Platform login for the delegation board (falls back to `email`). */
  loginEmail: string | null;
  phone: string | null;
  designation: string | null;
  order: number;
}

/** One funding top-up HR receives. Balance = lifetime top-ups − lifetime
 *  fixed+variable expenses (field_staff never touches the balance). */
export interface FundTxnInput {
  title: string;
  amount: number;
  txnDate: string;
  notes: string | null;
}


export interface InventoryItemInput {
  name: string;
  categoryId: string | null;
  category: string | null;
  unit: string;
  reorderLevel: number;
  unitCost: number | null;
  notes: string | null;
  order: number;
  openingQty: number;
  openingDate: string;
}

export interface InventoryItemPatch {
  name?: string;
  categoryId?: string | null;
  category?: string | null;
  unit?: string;
  reorderLevel?: number;
  unitCost?: number | null;
  notes?: string | null;
  order?: number;
}

export interface InventoryTxnInput {
  itemId: string;
  txnType: InventoryMoveType;
  quantity: number;
  txnDate: string;
  notes: string | null;
  logExpense: boolean;
  expenseAmount: number | null;
  expenseType: ExpenseType;
  expenseCategory: string | null;
  paymentMode: string | null;
}

export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'intern'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

/** Attendance is a record of the day, never a holiday: HR decides holidays in
 *  the holiday calendar (migration 0186 retires the old 'holiday' status).
 *  'late' and 'short_leave' were added on 2026-11-28 — 'late' is derived from
 *  the employee's shift window (HR can also set it by hand), 'short_leave' is
 *  a day the employee was in but away for part of the shift. */
export const ATTENDANCE_STATUSES = ['present', 'late', 'half_day', 'short_leave', 'absent'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

/** Built-in leave type codes seeded by migration 0283. The live list lives in
 *  HumanResourcesLeaveType (Controller) — a leave row stores the stable code. */
export const LEAVE_TYPES = ['casual', 'sick', 'earned', 'unpaid', 'other'] as const;

export type LeaveType = string;

/** How much of a working day a leave takes. `short` is a recorded time window
 *  that does not move pay; `half_day` is worth 0.5 working days. */
export const LEAVE_DURATIONS = ['full_day', 'half_day', 'short'] as const;
export type LeaveDuration = (typeof LEAVE_DURATIONS)[number];

/** Employee application lifecycle (migration 0153). HR-recorded leaves are
 *  created already `approved`, so attendance/payroll behaviour is unchanged. */
export const LEAVE_REQUEST_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type LeaveRequestStatus = (typeof LEAVE_REQUEST_STATUSES)[number];

export const COMPONENT_TYPES = ['earning', 'deduction'] as const;
export type ComponentType = (typeof COMPONENT_TYPES)[number];

export const COMPONENT_CALC_TYPES = ['fixed', 'percent_basic', 'percent_gross', 'formula', 'balance'] as const;
export type ComponentCalcType = (typeof COMPONENT_CALC_TYPES)[number];

export const SALARY_INPUT_MODES = ['gross', 'basic'] as const;
export type SalaryInputMode = (typeof SALARY_INPUT_MODES)[number];

export const PAYROLL_STATUSES = ['draft', 'finalized', 'paid'] as const;
export type PayrollStatus = (typeof PAYROLL_STATUSES)[number];

export const DISPLAY_NAME_MODES = ['legal', 'character', 'designation'] as const;
export type DisplayNameMode = (typeof DISPLAY_NAME_MODES)[number];

export interface EmployeeInput {
  name: string;
  characterName: string | null;
  useCharacterName: boolean;
  /** Dashboard display choice: legal | character | designation (mig 0240). */
  displayNameMode: DisplayNameMode;
  employeeCode: string | null;
  email: string | null;
  /** Platform login email (falls back to `email` when empty). */
  loginEmail: string | null;
  phone: string | null;
  designation: string | null;
  department: string | null;
  photoUrl: string | null;
  joiningDate: string | null;
  exitDate: string | null;
  employmentType: EmploymentType;
  /** Assigned shift; NULL = the employment-type default shift. */
  shiftId: string | null;
  active: boolean;
  dateOfBirth: string | null;
  address: string | null;
  emergencyContactName: string | null;
  /** Reused column — surfaced in the UI as "Personal Email". */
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
  order: number;
}

export type EmployeePatch = Partial<EmployeeInput> & { deleted?: boolean };

export interface SalaryComponentInput {
  name: string;
  componentType: ComponentType;
  calcType: ComponentCalcType;
  value: number;
  formula: string | null;
  code: string | null;
  cap: number | null;
  floor: number | null;
  isBasic: boolean;
  order: number;
}

export interface SalaryTemplateInput {
  name: string;
  description: string | null;
  inputMode: SalaryInputMode;
  isDefault: boolean;
  components: SalaryComponentInput[];
}

export interface SalaryPlanInput {
  templateId: string;
  inputAmount: number;
  components?: SalaryComponentInput[];
}

export interface ShiftInput {
  name: string;
  /** NULL = the company default (applies to every employment type). */
  employmentType: EmploymentType | null;
  /** HH:mm IST. */
  startTime: string;
  /** HH:mm IST; an end at or before the start is an overnight shift. */
  endTime: string;
  graceMinutes: number;
  active: boolean;
  order: number;
}

export type ShiftPatch = Partial<ShiftInput>;

export interface AttendanceRowInput {
  memberId: string;
  date: string;
  inTime: string | null;
  outTime: string | null;
  status: AttendanceStatus;
  notes: string | null;
}

export interface LeaveInput {
  memberId: string;
  leaveType: LeaveType;
  paid: boolean;
  startDate: string;
  endDate: string;
  reason: string | null;
  durationType: LeaveDuration;
  fromTime: string | null;
  toTime: string | null;
  days: number;
}

/** A holiday is one date, a continuous range, or every <weekday> inside a
 *  window. Payroll pays all of them (a holiday stays a working, paid day). */
export const HOLIDAY_KINDS = ['single', 'range', 'weekday'] as const;
export type HolidayKind = (typeof HOLIDAY_KINDS)[number];

export interface HolidayInput {
  kind: HolidayKind;
  /** Set for kind='single', null for a range/weekday rule. */
  date: string | null;
  startDate: string;
  endDate: string;
  /** 0 = Sunday … 6 = Saturday; null unless kind='weekday'. */
  weekday: number | null;
  name: string;
}

export interface PayrollLine {
  name: string;
  amount: number;
}

export interface PayrollLinesPatch {
  earnings?: PayrollLine[];
  deductions?: PayrollLine[];
  notes?: string | null;
}
