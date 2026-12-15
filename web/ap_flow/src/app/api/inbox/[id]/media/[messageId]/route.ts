import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getConversation, getMessage } from "@/lib/inbox";
import { fetchInboundMedia } from "@/lib/meta";
import { getMetaSettings } from "@/lib/settings";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; messageId: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Sign in required.", { status: 401 });
  const { id, messageId } = await params;
  const conversation = await getConversation(id);
  if (!conversation) return new NextResponse("Conversation not found.", { status: 404 });
  const message = await getMessage(messageId, id);
  if (!message?.media_id) return new NextResponse("Media not found.", { status: 404 });

  try {
    const config = await getMetaSettings();
    const media = await fetchInboundMedia(config, message.media_id);
    const disposition = ["IMAGE", "STICKER", "VIDEO", "AUDIO"].includes(message.type) ? "inline" : "attachment";
    return new NextResponse(media.bytes, {
      headers: {
        "Content-Type": media.mime,
        "Content-Length": String(media.bytes.byteLength),
        "Content-Disposition": disposition + '; filename="whatsapp-media"',
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Could not load inbound WhatsApp media", {
      messageId,
      error: error instanceof Error ? error.message : String(error),
    });
    return new NextResponse("Media unavailable.", { status: 502 });
  }
}