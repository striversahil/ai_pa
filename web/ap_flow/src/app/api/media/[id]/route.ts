import { NextResponse } from "next/server";
import { getMediaAsset, mediaBytes } from "@/lib/media";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Attachment not found." }, { status: 404 });
  }
  const asset = await getMediaAsset(id);
  const bytes = asset ? mediaBytes(asset.data) : null;
  if (!asset || !bytes) {
    return NextResponse.json({ error: "Attachment not found." }, { status: 404 });
  }
  const filename = asset.filename.replace(/["\\\r\n]/g, "_");
  return new NextResponse(bytes, {
    headers: {
      "Content-Type": asset.mime,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": 'inline; filename="' + filename + '"',
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
}