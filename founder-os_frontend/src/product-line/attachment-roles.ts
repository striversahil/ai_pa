// attachment-roles.ts — shared attachment disposition labels/options (mirror:
// backend product-line/attachments.ts#ATTACHMENT_ROLES).
import type { AttachmentRole } from "./types";

export const ATTACHMENT_ROLE_OPTIONS: { value: AttachmentRole; label: string }[] = [
  { value: "photo", label: "Product photo" },
  { value: "diagram", label: "Diagram" },
  { value: "video", label: "Product video" },
  { value: "other", label: "Other" },
  { value: "custom", label: "Custom…" },
];

export const ATTACHMENT_ROLE_LABEL: Record<AttachmentRole, string> = {
  photo: "Product photo",
  diagram: "Diagram",
  video: "Product video",
  other: "Other",
  custom: "Custom",
};

export function attachmentDispositionLabel(role: AttachmentRole | undefined | null, roleLabel?: string | null): string {
  const r = (role ?? "other") as AttachmentRole;
  if (r === "custom") return String(roleLabel ?? "").trim() || "Custom";
  return ATTACHMENT_ROLE_LABEL[r] ?? "Other";
}
