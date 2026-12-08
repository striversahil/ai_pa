import type { Context, Next } from "hono";
import type { AppEnv, DeviceAuth, Env } from "../env";
import { sha256Hex } from "./crypto";
import { jsonError, bearer, clientIp, userAgent } from "./http";
import { nowIso } from "./time";

export async function getHrSession(c: Context<AppEnv>, env: Env) {
  const token = bearer(c);
  if (!token) return null;
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare("SELECT id, expiresAt FROM HrSession WHERE tokenHash = ?")
    .bind(hash)
    .first<{ id: string; expiresAt: string }>();
  if (!row || row.expiresAt <= nowIso()) return null;
  return row;
}

export async function requireHr(c: Context<AppEnv>, next: Next) {
  const session = await getHrSession(c, c.env);
  if (!session) return jsonError(c, 401, "hr_unauthorized", "HR sign-in required.");
  c.set("hr", { id: session.id, expiresAt: session.expiresAt });
  await next();
}

export async function authenticateDevice(c: Context<AppEnv>): Promise<DeviceAuth | null> {
  const token = c.req.header("x-device-token");
  if (!token) return null;
  const hash = await sha256Hex(token);
  const row = await c.env.DB.prepare(
    `SELECT d.id AS deviceId, d.employeeId, d.label, d.createdAt, d.lastSeenAt,
            e.name, e.employeeCode, e.designation, e.department, e.email,
            e.shiftStart, e.shiftEnd, e.active
       FROM Device d JOIN Employee e ON e.id = d.employeeId
      WHERE d.tokenHash = ? AND d.revokedAt IS NULL AND e.active = 1`,
  )
    .bind(hash)
    .first<{
      deviceId: string;
      employeeId: string;
      label: string | null;
      createdAt: string;
      lastSeenAt: string | null;
      name: string;
      employeeCode: string | null;
      designation: string | null;
      department: string | null;
      email: string | null;
      shiftStart: string;
      shiftEnd: string;
      active: number;
    }>();
  if (!row) return null;
  const stale = !row.lastSeenAt || Date.now() - Date.parse(row.lastSeenAt) > 10 * 60 * 1000;
  if (stale) {
    c.executionCtx.waitUntil(
      c.env.DB.prepare("UPDATE Device SET lastSeenAt = ? WHERE id = ?").bind(nowIso(), row.deviceId).run(),
    );
  }
  return {
    device: {
      id: row.deviceId,
      employeeId: row.employeeId,
      label: row.label,
      createdAt: row.createdAt,
      lastSeenAt: row.lastSeenAt,
    },
    employee: {
      id: row.employeeId,
      name: row.name,
      employeeCode: row.employeeCode,
      designation: row.designation,
      department: row.department,
      email: row.email,
      shiftStart: row.shiftStart,
      shiftEnd: row.shiftEnd,
      active: row.active,
    },
  };
}

export async function requireDevice(c: Context<AppEnv>): Promise<DeviceAuth | Response> {
  const auth = await authenticateDevice(c);
  if (!auth) return jsonError(c, 401, "device_unauthorized", "Pair this device again to continue.");
  return auth;
}
