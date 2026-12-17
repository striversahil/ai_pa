import { NextResponse } from "next/server";
import { unsubscribeByToken } from "@/lib/email-events";

export const dynamic = "force-dynamic";

function page(title: string, message: string): string {
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    "<title>" +
    title +
    "</title></head>" +
    '<body style="margin:0;background:#f8fafc;font-family:Arial,sans-serif;color:#0f172a;">' +
    '<main style="max-width:460px;margin:12vh auto;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:32px;text-align:center;">' +
    '<h1 style="margin:0 0 10px;font-size:20px;">' +
    title +
    "</h1>" +
    '<p style="margin:0;color:#64748b;font-size:14px;line-height:1.6;">' +
    message +
    "</p></main></body></html>"
  );
}

function htmlResponse(body: string, status = 200): NextResponse {
  return new NextResponse(body, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

async function tokenFromPost(request: Request): Promise<string> {
  const url = new URL(request.url);
  const query = url.searchParams.get("token") || "";
  if (query) return query;
  const contentType = request.headers.get("content-type") || "";
  try {
    if (contentType.includes("application/json")) {
      const body = (await request.json()) as { token?: string };
      return String(body?.token || "");
    }
    const text = await request.text();
    const params = new URLSearchParams(text);
    return params.get("token") || "";
  } catch {
    return "";
  }
}

export async function GET(request: Request): Promise<NextResponse> {
  const token = new URL(request.url).searchParams.get("token") || "";
  const wantsJson = (request.headers.get("accept") || "").includes("application/json");
  const result = await unsubscribeByToken(token, "link");
  if (!result) {
    if (wantsJson) return NextResponse.json({ error: "Unsubscribe link is invalid or expired." }, { status: 404 });
    return htmlResponse(page("Link not valid", "This unsubscribe link is invalid or has expired."), 404);
  }
  if (wantsJson) return NextResponse.json({ ok: true });
  return htmlResponse(
    page(
      "You are unsubscribed",
      "You will no longer receive marketing emails from this sender. This can take effect immediately."
    )
  );
}

/** RFC 8058 one-click unsubscribe: mail clients POST here without opening a page. */
export async function POST(request: Request): Promise<NextResponse> {
  const token = await tokenFromPost(request);
  const result = await unsubscribeByToken(token, "one-click");
  if (!result) {
    return NextResponse.json({ error: "Unsubscribe link is invalid or expired." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
