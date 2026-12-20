"use client";

// EnquiryMediaStrip — the ONE renderer for client-shared enquiry media.
// Sales (SpecificationsSection), Procurement (ProcurementItemCard) and
// Management (ManagementRatesPanel / ManagementReview) all receive the same
// EnquiryMedia shape (`image` | `video` | `pdf`); every desk must be able to
// SEE what the client sent. Kept framework-free apart from DOM tags so a
// desk cannot quietly drop a media type.
import type { ReactNode } from "react";
import type { EnquiryMedia } from "@/types";

type OpenLightbox = (url: string, list: string[], index: number) => void;

const THUMB = {
  sm: "w-14 h-14",
  md: "w-20 h-20",
} as const;

/** Photos / video / PDFs attached to one enquiry item. Renders nothing when
 *  the item carries no media (queue payloads strip it until the modal fetches
 *  the whole row). */
export function ItemMediaStrip({
  media,
  onOpen,
  onRemove,
  size = "sm",
}: {
  media?: EnquiryMedia[];
  onOpen?: OpenLightbox;
  /** When set, each attachment gets a remove (×) control (quote item editor). */
  onRemove?: (index: number) => void;
  size?: keyof typeof THUMB;
}) {
  const list = (media ?? []).filter((m) => m && m.url);
  if (list.length === 0) return null;
  const images = list.filter((m) => m.type === "image").map((m) => m.url);
  const dims = THUMB[size];
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {list.map((m, i) => {
        let item: ReactNode;
        if (m.type === "video") {
          item = (
            <video
              src={m.url}
              controls
              preload="metadata"
              className="w-20 h-14 rounded-lg object-cover border border-[var(--border-card)] bg-black"
            />
          );
        } else if (m.type === "pdf") {
          item = (
            <a
              href={m.url}
              download={m.name || `enquiry-attachment-${i + 1}.pdf`}
              title={m.name || "PDF attachment"}
              className="px-2 py-1.5 rounded-lg border border-[var(--border-card)] bg-red-500/10 hover:bg-red-500/20 transition-colors text-[10px] font-bold text-[var(--text-primary)] truncate max-w-[10rem]"
            >
              {m.name || `PDF ${i + 1}`}
            </a>
          );
        } else {
          const idx = Math.max(0, images.indexOf(m.url));
          const thumb = (
            <img
              src={m.url}
              alt={m.name || `Client attachment ${i + 1}`}
              className={`${dims} rounded-lg object-cover border border-[var(--border-card)]`} loading="lazy" decoding="async" />
          );
          item = onOpen ? (
            <button
              type="button"
              onClick={() => onOpen(m.url, images.length > 0 ? images : [m.url], idx)}
              className="p-0 border-0 bg-transparent cursor-zoom-in"
              aria-label={`Open client attachment ${i + 1}`}
            >
              {thumb}
            </button>
          ) : (
            <a href={m.url} target="_blank" rel="noreferrer">
              {thumb}
            </a>
          );
        }
        if (!onRemove) return <span key={`${m.url}-${i}`} className="inline-flex">{item}</span>;
        return (
          <span key={`${m.url}-${i}`} className="relative inline-flex">
            {item}
            <button
              type="button"
              onClick={() => onRemove(i)}
              title="Remove attachment"
              aria-label={`Remove attachment ${i + 1}`}
              className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full border border-white/20 bg-black/75 text-[11px] font-bold leading-none text-white hover:bg-black"
            >
              ×
            </button>
          </span>
        );
      })}
    </div>
  );
}

/** Enquiry-level image URLs (legacy technical drawings & photos still shown
 *  on the sales desk). */
export function ImageAttachments({
  urls,
  onOpen,
  size = "md",
}: {
  urls?: string[];
  onOpen?: OpenLightbox;
  size?: keyof typeof THUMB;
}) {
  const media: EnquiryMedia[] = (urls ?? [])
    .filter(Boolean)
    .map((url) => ({ type: "image", url }));
  return <ItemMediaStrip media={media} onOpen={onOpen} size={size} />;
}
