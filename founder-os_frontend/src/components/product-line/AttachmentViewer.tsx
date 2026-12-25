"use client";

// AttachmentViewer.tsx — one Product Line attachment opened large. Reuses the
// existing Lightbox (images), PdfViewer (PDFs) and Modal (video/embed/generic).
import React from "react";
import Lightbox from "@/components/Lightbox";
import Modal from "@/components/Modal";
import PdfViewer from "@/components/PdfViewer";
import type { ProductAttachment } from "@/product-line/types";

function ExternalActions({ att }: { att: ProductAttachment }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {att.downloadUrl && att.provider !== "youtube" ? (
        <a
          href={att.downloadUrl}
          target="_blank"
          rel="noreferrer"
          download={att.fileName || undefined}
          className="rounded-full bg-brand-indigo px-3 py-1 text-xs font-bold text-white"
        >
          Download
        </a>
      ) : null}
      {att.openUrl && att.openUrl !== att.url ? (
        <a
          href={att.openUrl}
          target="_blank"
          rel="noreferrer"
          className="rounded-full border border-[var(--border-card)] px-3 py-1 text-xs font-semibold text-[var(--text-secondary)]"
        >
          {att.provider === "youtube" ? "Open on YouTube" : att.provider === "drive" ? "Open in Drive" : "Open link"}
        </a>
      ) : null}
    </div>
  );
}

export function AttachmentViewer({ att, onClose }: { att: ProductAttachment; onClose: () => void }) {
  const isDrive = att.provider === "drive";
  const isYoutube = att.provider === "youtube";
  if (att.kind === "image" && !isDrive) {
    return <Lightbox images={[att.url]} initialIndex={0} image={att.url} onClose={onClose} />;
  }
  if (att.kind === "pdf" && !isDrive) {
    return <PdfViewer url={att.url} name={att.fileName || att.title} onClose={onClose} />;
  }

  const embed = isDrive || isYoutube;
  const video = !embed && att.kind === "video";
  return (
    <Modal title={att.title} subtitle={att.fileName || att.mime || "Attachment"} onClose={onClose} wide>
      <div className="space-y-3">
        {embed ? (
          <iframe
            src={att.embedUrl || att.url}
            title={att.title}
            className="h-[65vh] w-full rounded-lg border border-[var(--border-card)] bg-black"
            allow="autoplay; fullscreen; encrypted-media"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : video ? (
          <video src={att.url} controls autoPlay className="max-h-[65vh] w-full rounded-lg bg-black" />
        ) : (
          <div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] p-6 text-center text-sm text-[var(--text-secondary)]">
            <p className="font-bold text-[var(--text-primary)]">{att.title}</p>
            <p className="mt-1 text-xs text-[var(--text-tertiary)]">{att.fileName || att.mime || "External link"}</p>
          </div>
        )}
        <ExternalActions att={att} />
      </div>
    </Modal>
  );
}
