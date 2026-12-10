// api.ts — the ONE place this app talks to the server.
//
// Every call is same-origin: /api/* is proxied to the Founder OS worker by
// functions/api/[[path]].ts, so no API hostname is ever baked into a build
// (a retired worker used to make this app unreachable). Device calls carry
// the paired token as a Bearer credential.
import { toMe, toPair, toPunch, type StoredDeviceHint } from "./mapping";
import type {
  DeviceMePayload, DevicePairPayload, DevicePunchPayload, MeResponse, PairResponse, PunchResponse,
} from "./types";

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const NETWORK_ERROR = "Could not reach the attendance server. Check your connection and try again.";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
      cache: "no-store",
    });
  } catch {
    throw new ApiError(NETWORK_ERROR, 0);
  }
  const text = await response.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!response.ok) {
    const message = typeof body?.error === "string" && body.error
      ? body.error
      : response.status === 401
        ? "Pair this device again to continue."
        : `The server refused that (${response.status}). Try again.`;
    throw new ApiError(message, response.status, body?.code);
  }
  if (!body) throw new ApiError("The attendance server sent an unexpected reply.", response.status);
  return body as T;
}

function auth(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

export const api = {
  /** Redeem HR's six-digit code for a device token. */
  async pair(code: string, label: string): Promise<PairResponse> {
    const raw = await request<DevicePairPayload>("/api/attendance/pair", {
      method: "POST",
      body: JSON.stringify({ code, label }),
    });
    return toPair(raw);
  },

  /** Today's state, the office setup the phone needs, and the employee's history. */
  async me(token: string, hint: StoredDeviceHint = {}): Promise<MeResponse> {
    const raw = await request<DeviceMePayload>("/api/attendance/me", { headers: auth(token) });
    return toMe(raw, hint);
  },

  /** Present the office QR + a fresh fix; the server verifies both. */
  async punch(token: string, body: {
    punchId: string;
    kind: "in" | "out";
    qr: string;
    latitude: number;
    longitude: number;
    accuracyM: number;
    capturedAt: string;
  }): Promise<PunchResponse> {
    const raw = await request<DevicePunchPayload>("/api/attendance/punch", {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify(body),
    });
    return toPunch(raw);
  },

  /** Employee-initiated removal of this device. */
  async unpair(token: string): Promise<{ ok: true }> {
    return request<{ ok: true }>("/api/attendance/unpair", { method: "POST", headers: auth(token) });
  },
};
