-- Attendance System — D1 schema. Additive, standalone database.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS Employee (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  employeeCode TEXT UNIQUE,
  designation TEXT,
  department TEXT,
  email TEXT,
  shiftStart TEXT NOT NULL DEFAULT '09:00',
  shiftEnd TEXT NOT NULL DEFAULT '18:00',
  active INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS AttendanceDay (
  id TEXT PRIMARY KEY,
  employeeId TEXT NOT NULL REFERENCES Employee(id),
  date TEXT NOT NULL,
  inTime TEXT,
  outTime TEXT,
  status TEXT NOT NULL DEFAULT 'present',
  notes TEXT,
  createdBy TEXT,
  updatedBy TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  UNIQUE (employeeId, date)
);
CREATE INDEX IF NOT EXISTS idx_attendance_day_date ON AttendanceDay(date);

CREATE TABLE IF NOT EXISTS AttendancePunch (
  id TEXT PRIMARY KEY,
  employeeId TEXT NOT NULL REFERENCES Employee(id),
  date TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('in', 'out')),
  punchId TEXT NOT NULL UNIQUE,
  atTime TEXT NOT NULL,
  at TEXT NOT NULL,
  latitude REAL,
  longitude REAL,
  accuracyM REAL,
  distanceM REAL,
  siteId TEXT,
  siteName TEXT,
  qrId TEXT,
  deviceId TEXT,
  ip TEXT,
  userAgent TEXT,
  createdAt TEXT NOT NULL,
  UNIQUE (employeeId, date, kind)
);
CREATE INDEX IF NOT EXISTS idx_attendance_punch_date ON AttendancePunch(date);
CREATE INDEX IF NOT EXISTS idx_attendance_punch_employee_at ON AttendancePunch(employeeId, at);

CREATE TABLE IF NOT EXISTS AttendanceSite (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  radiusM INTEGER NOT NULL DEFAULT 100,
  maxAccuracyM INTEGER NOT NULL DEFAULT 60,
  active INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS AttendanceQr (
  id TEXT PRIMARY KEY,
  siteId TEXT NOT NULL REFERENCES AttendanceSite(id),
  token TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  createdBy TEXT,
  createdAt TEXT NOT NULL,
  rotatedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_attendance_qr_active ON AttendanceQr(siteId, active);

CREATE TABLE IF NOT EXISTS PairingCode (
  id TEXT PRIMARY KEY,
  employeeId TEXT NOT NULL REFERENCES Employee(id),
  codeHash TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  usedAt TEXT,
  createdBy TEXT,
  createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pairing_code_hash ON PairingCode(codeHash, usedAt);

CREATE TABLE IF NOT EXISTS Device (
  id TEXT PRIMARY KEY,
  employeeId TEXT NOT NULL REFERENCES Employee(id),
  tokenHash TEXT NOT NULL UNIQUE,
  label TEXT,
  userAgent TEXT,
  ip TEXT,
  createdAt TEXT NOT NULL,
  lastSeenAt TEXT,
  revokedAt TEXT
);
CREATE INDEX IF NOT EXISTS idx_device_employee ON Device(employeeId, revokedAt);

CREATE TABLE IF NOT EXISTS HrSession (
  id TEXT PRIMARY KEY,
  tokenHash TEXT NOT NULL UNIQUE,
  createdAt TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  lastSeenAt TEXT,
  ip TEXT,
  userAgent TEXT
);
CREATE INDEX IF NOT EXISTS idx_hr_session_expiry ON HrSession(expiresAt);

CREATE TABLE IF NOT EXISTS RateLimit (
  key TEXT PRIMARY KEY,
  windowStart INTEGER NOT NULL,
  count INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS QueueOutbox (
  id TEXT PRIMARY KEY,
  topic TEXT NOT NULL,
  payloadJson TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  sentAt TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  lastError TEXT
);
CREATE INDEX IF NOT EXISTS idx_queue_outbox_pending ON QueueOutbox(sentAt, createdAt);

CREATE TABLE IF NOT EXISTS AttendanceQueueEvent (
  id TEXT PRIMARY KEY,
  messageId TEXT,
  type TEXT NOT NULL,
  employeeId TEXT,
  employeeName TEXT,
  payloadJson TEXT NOT NULL,
  receivedAt TEXT NOT NULL,
  ignored INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_queue_event_received ON AttendanceQueueEvent(receivedAt);

-- Roster seeded from the founder-os HR register (20 active employees).
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('8a813ec8-6dd2-4a26-97c2-f3db99a0227d', 'Amit Kumar Jha', 'BUI-026', 'Field Staff', 'Sales', NULL, '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('3fcfa119-76c8-4140-bf4e-7f2d09125cae', 'Anand Sharma', 'BUI-019', 'Team Lead', 'Sales', 'millingworlddpg@gmail.com', '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('a79502a0-890c-4fb0-96d1-aecd829ce47d', 'Deepanshu Makhija', 'BUI-009', 'Telecaller', 'Sales', 'sales.region.2.01@gmail.com', '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('87a36ac7-1454-485a-a425-c13d3cb169bc', 'Harish Kumar Thakur', 'BUI-023', 'Field Staff', 'Sales', NULL, '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('93964b2f-eb4c-4845-9cf9-e4bc34fc033d', 'Heena Sagar', 'BUI-010', 'Telecaller', 'Sales', 'sales.region.3.01@gmail.com', '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('e2604f33-f787-423c-98d1-8135b820fa87', 'Kamal Ladwani', 'BUI-017', 'Telecaller', 'Sales', 'sales.region.4.01@gmail.com', '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('cf322264-3f8c-4824-ad30-5079475c4d4f', 'Kishan Pal', 'BUI-005', 'Senior Accountant', 'Accounts', 'acc.themilling@gmail.com', '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('fc800052-08c1-4b22-9480-b403335a7968', 'Lata Sharma', 'BUI-013', 'Telecaller', 'Sales', 'sales.region.2.02@gmail.com', '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('a0cea870-88dc-4592-bf0c-3c000f94af8c', 'Muskan Rathore', 'BUI-003', 'Sales Head', 'Sales', 'sales4bui@gmail.com', '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('1f9ec1bf-72f0-4d44-a3ec-f9b825e49334', 'Neer Malhotra', 'BUI-002', 'Junior Accountant', 'Account', 'rajeev.m4530@gmail.com', '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('5eb8fb8e-00b3-4a4b-a188-9e536ece6b29', 'Omkar Singh', 'BUI-011', 'Field Staff', 'Sales', NULL, '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('c724254a-40aa-4f13-92f6-b74efebaca1d', 'Prakash Kumar', 'BUI-004', 'Digital Marketing - Senior', 'IT', 'prakashwaskumar@gmail.com', '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('cc5b9dbb-aa00-41fb-8228-7e94fa925fba', 'Rahul Mehta', 'BUI-025', NULL, NULL, NULL, '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('6ee2c59b-a136-401e-b2eb-288c92e46ad6', 'Rahul Singh', 'BUI-008', 'Procurement', 'Operations & Support', 'purchasethemilling@gmail.com', '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('8d46b602-44b3-430c-8170-e356a2536106', 'Raja', 'BUI-012', 'Telecaller', 'Sales', 'sales.region.1.01@gmail.com', '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('d93c117f-a51c-493e-9866-82d903f74e42', 'Rajat Tomer', 'BUI-007', 'Digital Marketing - Junior', 'Digital Marketing', 'sales.themilling@gmail.com', '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('b474e140-53e4-4e3d-92e3-95903a9c861a', 'Rani Daniel', 'BUI-006', 'Telecaller', 'Sales', 'sales.region.4.002@gmail.com', '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('361f75ac-14f6-428e-8702-d0e71e2202d9', 'Sahil Kumar Jha', 'BUI-027', 'AI Automation Specialist', 'Operations & Support', 'mis.themilling@gmail.com', '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('517463f6-3b88-4efd-b212-b106bd8138f9', 'Samarjeet Kaur', 'BUI-016', 'Telecaller', 'Sales', 'sales.region.1.02@gmail.com, sievecleaners@gmail.com', '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
INSERT OR IGNORE INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES ('e3a3cb10-f5a3-4d72-820c-c708f91f5e0a', 'Shaily Sharma', 'BUI-001', 'HR', 'Operations & Support', 'hr.themilling@gmail.com, ea.themilling@gmail.com', '09:00', '18:00', 1, '2026-12-08T09:11:27.654Z', '2026-12-08T09:11:27.654Z');
