import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { MAX_MEDIA_BYTES, isAllowedMediaType, saveMediaAsset } from "@/lib/media";

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return bad("Choose a file to upload.");
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return bad("Choose a file to upload.");
  }
  if (file.size > MAX_MEDIA_BYTES) {
    return bad("That file is too large. Template samples must be under 1.6 MB.");
  }
  const mime = (file.type || "application/octet-stream").toLowerCase();
  if (!isAllowedMediaType(mime)) {
    return bad("Use a JPG, PNG, WebP, GIF, MP4, 3GP or PDF file.");
  }

  try {
    const asset = await saveMediaAsset({
      filename: file.name || "attachment",
      mime,
      bytes: await file.arrayBuffer(),
    });
    const origin = new URL(request.url).origin;
    return ok(
      {
        id: asset.id,
        url: origin + "/api/media/" + asset.id,
        filename: asset.filename,
        mime: asset.mime,
        size: asset.size,
      },
      201
    );
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not store that attachment.", 500);
  }
}