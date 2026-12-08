export interface Env {
  DB: D1Database;
  ATTENDANCE_QUEUE: Queue;
  HR_PASSCODE: string;
  ALLOWED_ORIGINS: string;
}

export interface HrSession {
  id: string;
  expiresAt: string;
}

export interface DeviceAuth {
  device: {
    id: string;
    employeeId: string;
    label: string | null;
    createdAt: string;
    lastSeenAt: string | null;
  };
  employee: {
    id: string;
    name: string;
    employeeCode: string | null;
    designation: string | null;
    department: string | null;
    email: string | null;
    shiftStart: string;
    shiftEnd: string;
    active: number;
  };
}

export type AppEnv = {
  Bindings: Env;
  Variables: {
    hr: HrSession;
  };
};
