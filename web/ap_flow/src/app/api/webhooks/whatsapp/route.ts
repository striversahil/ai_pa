import { NextResponse } from "next/server";
import { handleMetaWebhookGet, handleMetaWebhookPost } from "@/lib/meta-webhook";

export async function GET(request: Request): Promise<NextResponse> {
  return handleMetaWebhookGet(request);
}

export async function POST(request: Request): Promise<NextResponse> {
  return handleMetaWebhookPost(request, {
    fields: ["messages", "message_template_status_update"],
  });
}
