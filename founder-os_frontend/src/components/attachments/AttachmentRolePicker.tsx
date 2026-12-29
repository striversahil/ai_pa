"use client";

// AttachmentRolePicker.tsx — shared disposition selector for product
// attachments: Product photo / Diagram / Product video / Other / Custom….
// A custom role reveals its own short label input.
import React, { useEffect, useState } from "react";
import { field } from "@/components/ui/tokens";
import { ATTACHMENT_ROLE_OPTIONS } from "@/product-line/attachment-roles";
import type { AttachmentRole } from "@/product-line/types";

export function AttachmentRolePicker({
  role,
  roleLabel,
  onChange,
  disabled = false,
  compact = false,
  deferCustomLabel = false,
  ariaLabel = "Attachment disposition",
}: {
  role: AttachmentRole;
  roleLabel: string;
  onChange: (role: AttachmentRole, roleLabel: string) => void;
  disabled?: boolean;
  compact?: boolean;
  /** Card mode: commit the custom label on blur/Enter, not per keystroke. */
  deferCustomLabel?: boolean;
  ariaLabel?: string;
}) {
  const [draft, setDraft] = useState(roleLabel);
  useEffect(() => { setDraft(roleLabel); }, [roleLabel, role]);
  const selectClass = compact
    ? "min-w-0 flex-1 rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]"
    : `${field} w-full text-xs`;
  const inputClass = compact
    ? "mt-1 w-full rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-1.5 py-0.5 text-[10px] text-[var(--text-primary)] outline-none focus:border-brand-indigo"
    : `${field} text-xs`;
  return (
    <div className={compact ? "min-w-0 flex-1 space-y-1" : "space-y-1.5"}>
      <select
        className={selectClass}
        value={role}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => {
          const next = e.target.value as AttachmentRole;
          onChange(next, next === "custom" ? roleLabel : "");
        }}
      >
        {ATTACHMENT_ROLE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {role === "custom" ? (
        <input
          className={inputClass}
          value={deferCustomLabel ? draft : roleLabel}
          maxLength={80}
          disabled={disabled}
          placeholder="Custom disposition (e.g. Installation guide)"
          aria-label="Custom disposition label"
          onChange={(e) => {
            if (deferCustomLabel) setDraft(e.target.value);
            else onChange("custom", e.target.value);
          }}
          onBlur={() => { if (deferCustomLabel && draft !== roleLabel) onChange("custom", draft); }}
          onKeyDown={(e) => { if (e.key === "Enter" && deferCustomLabel) (e.currentTarget as HTMLInputElement).blur(); }}
        />
      ) : null}
    </div>
  );
}

export default AttachmentRolePicker;
