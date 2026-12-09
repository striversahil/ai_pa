"use client";

import { useCallback, useState } from "react";
import { uploadTemplateAsset } from "@/core-quote/api";

const MAX = 1024 * 1024;
const OK = new Set(["image/png", "image/jpeg", "image/jpg", "image/bmp", "image/x-ms-bmp"]);

/** One place that owns template-image validation + the multipart call. */
export function useTemplateAsset() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const upload = useCallback(async (file: File): Promise<string | null> => {
    setError(null);
    if (!OK.has(file.type.toLowerCase())) { setError("Use a PNG, JPEG or BMP image."); return null; }
    if (file.size > MAX) { setError(`Image is ${(file.size / 1024 / 1024).toFixed(2)} MB — the maximum is 1 MB.`); return null; }
    setBusy(true);
    try { const asset = await uploadTemplateAsset(file); return asset.url; }
    catch (e: any) { setError(e?.message ?? "Upload failed."); return null; }
    finally { setBusy(false); }
  }, []);
  return { busy, error, upload, clearError: () => setError(null) };
}