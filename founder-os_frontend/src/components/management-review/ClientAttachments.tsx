"use client";

import { useState } from "react";
import { ImageAttachments } from "@/components/EnquiryMediaStrip";
import Lightbox from "@/components/Lightbox";

/** Client-shared drawings/photos on an enquiry. The Management Review modal
 *  used to show requirements text and item cards only, so anything the client
 *  attached at enquiry level was invisible to the approving desk. */
export default function ClientAttachments({ urls }: { urls?: string[] }) {
  const list = (urls ?? []).filter(Boolean);
  const [lightbox, setLightbox] = useState<{ images: string[]; index: number } | null>(null);
  if (list.length === 0) return null;
  return (
    <div className="space-y-1.5">
      <p className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]">
        Client images &amp; attachments ({list.length})
      </p>
      <ImageAttachments
        urls={list}
        onOpen={(_url, images, index) => setLightbox({ images, index })}
      />
      {lightbox && (
        <Lightbox
          images={lightbox.images}
          initialIndex={lightbox.index}
          image={null}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}
