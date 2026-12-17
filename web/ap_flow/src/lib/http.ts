import { NextResponse } from "next/server";

export function ok(
  data: unknown,
  status = 200,
  headers?: Record<string, string>
): NextResponse {
  return NextResponse.json(data, { status, headers });
}

export function bad(
  message: string,
  status = 400,
  extra: Record<string, unknown> = {},
  headers?: Record<string, string>
): NextResponse {
  return NextResponse.json({ error: message, ...extra }, { status, headers });
}

export function serverError(error: unknown): NextResponse {
  const message = error instanceof Error ? error.message : "Unexpected server error";
  return NextResponse.json({ error: message }, { status: 500 });
}

/** Public origin for links and webhook URLs, including behind a proxy. */
export function requestOrigin(request: Request): string {
  const url = new URL(request.url);
  const host = request.headers.get("host");
  if (!host) return url.origin;
  const proto = request.headers.get("x-forwarded-proto") || url.protocol.replace(":", "");
  return proto + "://" + host;
}
