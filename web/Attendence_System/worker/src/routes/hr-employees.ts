import { Hono } from "hono";
import type { AppEnv } from "../env";
import { requireHr } from "../lib/auth";
import { cleanText, jsonError, readJson, requireString } from "../lib/http";
import { isValidTime, nowIso, todayIst } from "../lib/time";

const app = new Hono<AppEnv>();

app.get("/hr/employees", requireHr, async (c) => {
  const date = todayIst();
  const rows = await c.env.DB.prepare(
    `SELECT e.*,
      (SELECT COUNT(*) FROM Device d WHERE d.employeeId = e.id AND d.revokedAt IS NULL) AS activeDevices,
      (SELECT status FROM AttendanceDay a WHERE a.employeeId = e.id AND a.date = ?) AS todayStatus,
      (SELECT inTime FROM AttendanceDay a WHERE a.employeeId = e.id AND a.date = ?) AS todayIn,
      (SELECT outTime FROM AttendanceDay a WHERE a.employeeId = e.id AND a.date = ?) AS todayOut
     FROM Employee e ORDER BY e.active DESC, e.name COLLATE NOCASE`,
  )
    .bind(date, date, date)
    .all<Record<string, unknown>>();
  return c.json({ date, employees: rows.results ?? [] });
});

interface EmployeeBody {
  name?: string;
  employeeCode?: string;
  designation?: string;
  department?: string;
  email?: string;
  shiftStart?: string;
  shiftEnd?: string;
  active?: boolean;
}

app.post("/hr/employees", requireHr, async (c) => {
  const body = await readJson<EmployeeBody>(c);
  const name = requireString(body?.name, 80);
  if (!name || name.length < 2) return jsonError(c, 400, "bad_request", "Employee name is required.");
  const employeeCode = cleanText(body?.employeeCode, 30).toUpperCase() || `BUI-${String(Date.now()).slice(-4)}`;
  const designation = cleanText(body?.designation, 80) || null;
  const department = cleanText(body?.department, 80) || null;
  const email = cleanText(body?.email, 160) || null;
  const shiftStart = isValidTime(body?.shiftStart) ? body!.shiftStart! : "09:00";
  const shiftEnd = isValidTime(body?.shiftEnd) ? body!.shiftEnd! : "18:00";
  const now = nowIso();
  const id = crypto.randomUUID();
  try {
    await c.env.DB.prepare(
      "INSERT INTO Employee (id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, active, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
    )
      .bind(id, name, employeeCode, designation, department, email, shiftStart, shiftEnd, now, now)
      .run();
  } catch {
    return jsonError(c, 409, "duplicate_code", "That employee code is already in use.");
  }
  const employee = await c.env.DB.prepare("SELECT * FROM Employee WHERE id = ?").bind(id).first();
  return c.json({ ok: true, employee }, 201 as never);
});

app.patch("/hr/employees/:id", requireHr, async (c) => {
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT * FROM Employee WHERE id = ?").bind(id).first<Record<string, unknown>>();
  if (!existing) return jsonError(c, 404, "not_found", "Employee not found.");
  const body = await readJson<EmployeeBody>(c);
  const name = body?.name === undefined ? existing.name : requireString(body.name, 80);
  if (!name || String(name).length < 2) return jsonError(c, 400, "bad_request", "Employee name is required.");
  const employeeCode = body?.employeeCode === undefined ? existing.employeeCode : cleanText(body.employeeCode, 30).toUpperCase();
  const designation = body?.designation === undefined ? existing.designation : cleanText(body.designation, 80) || null;
  const department = body?.department === undefined ? existing.department : cleanText(body.department, 80) || null;
  const email = body?.email === undefined ? existing.email : cleanText(body.email, 160) || null;
  const shiftStart = body?.shiftStart === undefined ? existing.shiftStart : (isValidTime(body.shiftStart) ? body.shiftStart : null);
  const shiftEnd = body?.shiftEnd === undefined ? existing.shiftEnd : (isValidTime(body.shiftEnd) ? body.shiftEnd : null);
  if (!shiftStart || !shiftEnd) return jsonError(c, 400, "bad_request", "Shift times must be HH:MM.");
  const active = typeof body?.active === "boolean" ? (body.active ? 1 : 0) : existing.active;
  const now = nowIso();
  try {
    await c.env.DB.prepare(
      "UPDATE Employee SET name = ?, employeeCode = ?, designation = ?, department = ?, email = ?, shiftStart = ?, shiftEnd = ?, active = ?, updatedAt = ? WHERE id = ?",
    )
      .bind(name, employeeCode || null, designation, department, email, shiftStart, shiftEnd, active, now, id)
      .run();
  } catch {
    return jsonError(c, 409, "duplicate_code", "That employee code is already in use.");
  }
  const employee = await c.env.DB.prepare("SELECT * FROM Employee WHERE id = ?").bind(id).first();
  return c.json({ ok: true, employee });
});

export default app;
