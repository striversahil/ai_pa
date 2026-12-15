"use client";

import { useState } from "react";
import { Download, ExternalLink, FileText, ImageOff, Mail, MapPin, Music2, Phone, Play } from "lucide-react";
import { mediaFilename, sharedContacts, sharedLocation, type SharedContact } from "@/lib/inbox-utils";
import type { MessageRecord } from "@/lib/types";

function mediaUrl(conversationId: string, messageId: string): string {
  return "/api/inbox/" + conversationId + "/media/" + messageId;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("") || "?";
}

export function InboxMessageMedia({
  message,
  conversationId,
}: {
  message: MessageRecord;
  conversationId: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!message.media_id) return null;
  const src = mediaUrl(conversationId, message.id);
  const filename = mediaFilename(message.raw) || "WhatsApp attachment";

  if (message.type === "IMAGE" || message.type === "STICKER") {
    if (failed) {
      return (
        <div className="flex items-center gap-2 rounded-lg bg-black/5 px-3 py-2 text-[11px] text-[var(--muted)]">
          <ImageOff size={14} /> Image could not be loaded
        </div>
      );
    }
    return (
      <a href={src} target="_blank" rel="noreferrer" className="mb-1.5 block overflow-hidden rounded-lg">
        {/* The image is authenticated through the ap_flow media proxy. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={filename}
          loading="lazy"
          onError={() => setFailed(true)}
          className={
            message.type === "STICKER"
              ? "max-h-32 max-w-[160px] object-contain"
              : "max-h-72 w-auto max-w-[320px] object-contain"
          }
        />
      </a>
    );
  }

  if (message.type === "VIDEO") {
    return (
      <div className="mb-1.5 overflow-hidden rounded-lg bg-black">
        <video src={src} controls preload="metadata" className="max-h-72 w-full max-w-[320px]" />
      </div>
    );
  }

  if (message.type === "AUDIO") {
    return (
      <div className="mb-1.5 flex min-w-[220px] items-center gap-2 rounded-lg bg-black/5 px-2.5 py-2">
        <Music2 size={17} className="shrink-0 text-[#596b13]" />
        <audio src={src} controls preload="metadata" className="h-8 w-[190px] max-w-full" />
      </div>
    );
  }

  if (message.type === "DOCUMENT") {
    return (
      <a
        href={src}
        download={filename}
        className="mb-1.5 flex max-w-[320px] items-center gap-2.5 rounded-lg bg-black/5 px-2.5 py-2 text-[var(--ink)] transition hover:bg-black/[0.08]"
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white text-rose-500 ring-1 ring-black/5">
          <FileText size={17} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[11.5px] font-semibold">{filename}</span>
          <span className="mt-0.5 block text-[9.5px] text-[var(--muted)]">Document · tap to download</span>
        </span>
        <Download size={14} className="shrink-0 text-[var(--muted)]" />
      </a>
    );
  }

  return (
    <a href={src} target="_blank" rel="noreferrer" className="mb-1 inline-flex items-center gap-1.5 text-[11px] underline">
      <Play size={12} /> Open attachment
    </a>
  );
}

export function SharedContactCard({ raw }: { raw: unknown }) {
  const contacts = sharedContacts(raw);
  if (contacts.length === 0) return <p className="text-[12px] text-[var(--muted)]">Shared contact</p>;
  return (
    <div className="space-y-2">
      <p className="text-[8.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">Shared contact</p>
      {contacts.map((contact, index) => (
        <SharedContactRow key={index} contact={contact} />
      ))}
    </div>
  );
}

function SharedContactRow({ contact }: { contact: SharedContact }) {
  return (
    <div className="min-w-[230px] max-w-[320px] rounded-xl border border-black/5 bg-white/82 p-2.5 shadow-[0_8px_22px_-20px_rgba(20,20,18,0.65)]">
      <div className="flex items-center gap-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#e8efc4] text-[11px] font-bold text-[#4c5c12]">
          {initials(contact.name)}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[12px] font-semibold text-[var(--ink)]">{contact.name}</span>
          {contact.organization ? <span className="block truncate text-[9.5px] text-[var(--muted)]">{contact.organization}</span> : null}
        </span>
      </div>
      {contact.phones.length > 0 ? (
        <div className="mt-2 space-y-1 border-t border-black/5 pt-2">
          {contact.phones.map((phone) => (
            <a key={phone} href={"tel:" + phone.replace(/[^+0-9]/g, "")} className="flex items-center gap-1.5 text-[10.5px] text-[#4f6112] hover:underline">
              <Phone size={10} /> {phone}
            </a>
          ))}
        </div>
      ) : null}
      {contact.emails.length > 0 ? (
        <div className="mt-1 space-y-1">
          {contact.emails.map((email) => (
            <a key={email} href={"mailto:" + email} className="flex items-center gap-1.5 text-[10.5px] text-[#4f6112] hover:underline">
              <Mail size={10} /> <span className="truncate">{email}</span>
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function SharedLocationCard({ raw }: { raw: unknown }) {
  const location = sharedLocation(raw);
  if (!location) return <p className="text-[12px] text-[var(--muted)]">Shared location</p>;
  const query = location.latitude + "," + location.longitude;
  return (
    <a
      href={"https://maps.google.com/?q=" + encodeURIComponent(query)}
      target="_blank"
      rel="noreferrer"
      className="mb-1 flex min-w-[230px] max-w-[320px] items-start gap-2.5 rounded-xl border border-black/5 bg-white/82 p-2.5 text-[var(--ink)] shadow-[0_8px_22px_-20px_rgba(20,20,18,0.65)] transition hover:bg-white"
    >
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#e8efc4] text-[#4c5c12]">
        <MapPin size={15} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11.5px] font-semibold">{location.name || "Shared location"}</span>
        {location.address ? <span className="mt-0.5 block text-[9.5px] leading-relaxed text-[var(--muted)]">{location.address}</span> : null}
        <span className="mt-1 inline-flex items-center gap-1 text-[9px] text-[#596b13]">Open in Maps <ExternalLink size={9} /></span>
      </span>
    </a>
  );
}