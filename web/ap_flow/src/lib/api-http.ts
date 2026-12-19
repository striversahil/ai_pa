import { NextResponse } from "next/server";

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(message: string, status = 400, code = "BAD_REQUEST", details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function apiOk(
  data: unknown,
  status = 200,
  meta?: Record<string, unknown>
): NextResponse {
  return NextResponse.json(meta ? { data, meta } : { data }, { status });
}

export function apiError(
  message: string,
  status = 400,
  code = "BAD_REQUEST",
  details?: unknown
): NextResponse {
  return NextResponse.json(
    { error: { code, message, ...(details === undefined ? {} : { details }) } },
    { status }
  );
}

export function apiFromError(error: unknown): NextResponse {
  if (error instanceof ApiError) {
    return apiError(error.message, error.status, error.code, error.details);
  }
  const meta = error as { httpStatus?: unknown; code?: unknown; title?: unknown } | null;
  const status =
    typeof meta?.httpStatus === "number" && meta.httpStatus >= 400 && meta.httpStatus < 600
      ? meta.httpStatus
      : 500;
  const rawCode = meta?.code;
  const code =
    typeof rawCode === "string"
      ? rawCode
      : typeof rawCode === "number"
        ? "META_" + rawCode
        : status === 500
          ? "INTERNAL_ERROR"
          : "REQUEST_FAILED";
  const message = error instanceof Error ? error.message : "Unexpected server error";
  return apiError(message, status, code);
}

export async function readJsonObject(
  request: Request,
  message = "Send the request body as a JSON object."
): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiError(message, 400, "INVALID_JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError(message, 400, "INVALID_BODY");
  }
  return body as Record<string, unknown>;
}

export function stringField(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function numberField(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function intQuery(value: string | null, fallback: number, min: number, max: number): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
}
