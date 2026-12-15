const MESSAGE_TYPES = new Set([
  "TEXT",
  "IMAGE",
  "VIDEO",
  "DOCUMENT",
  "AUDIO",
  "STICKER",
  "LOCATION",
  "CONTACTS",
  "INTERACTIVE",
  "BUTTON",
  "REACTION",
  "ORDER",
  "SYSTEM",
  "UNSUPPORTED",
]);

export interface InboundContent {
  type: string;
  body: string;
  mediaId: string | null;
  mediaMime: string | null;
}

export interface SharedContact {
  name: string;
  organization: string;
  phones: string[];
  emails: string[];
}

export interface SharedLocation {
  latitude: number;
  longitude: number;
  name: string;
  address: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asText(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  return /^(null|undefined|n\/a|na|-)$/i.test(text) ? "" : text;
}

function asList(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(asRecord) : [];
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function sharedContacts(raw: unknown): SharedContact[] {
  const message = asRecord(raw);
  return asList(message.contacts).slice(0, 10).map((contact) => {
    const name = asRecord(contact.name);
    const organization = asRecord(contact.org);
    const formatted =
      asText(name.formatted_name) ||
      [name.first_name, name.middle_name, name.last_name].map(asText).filter(Boolean).join(" ");
    // Meta repeats the same number in phone and wa_id; prefer the formatted phone.
    const phones = asList(contact.phones).map((phone) => asText(phone.phone) || asText(phone.wa_id));
    const emails = asList(contact.emails).map((email) => asText(email.email));
    return {
      name: formatted || "Shared contact",
      organization: [asText(organization.title), asText(organization.company)].filter(Boolean).join(" · "),
      phones: unique(phones),
      emails: unique(emails),
    };
  });
}

export function sharedLocation(raw: unknown): SharedLocation | null {
  const message = asRecord(raw);
  const location = asRecord(message.location);
  const latitude = Number(location.latitude);
  const longitude = Number(location.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return {
    latitude,
    longitude,
    name: asText(location.name),
    address: asText(location.address),
  };
}

export function mediaFilename(raw: unknown): string | null {
  const message = asRecord(raw);
  for (const key of ["document", "audio", "video", "image"]) {
    const media = asRecord(message[key]);
    const filename = asText(media.filename);
    if (filename) return filename;
  }
  return null;
}

export function isWindowOpen(expiresAt: string | null | undefined, now = Date.now()): boolean {
  if (!expiresAt) return false;
  const value = new Date(expiresAt).getTime();
  return Number.isFinite(value) && value > now;
}

export function previewText(value: string | null | undefined, max = 92): string {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}

type MessageLike = Record<string, any>;

function cap(value: unknown, fallback: string): string {
  const text = typeof value === "string" ? value.trim() : "";
  return text || fallback;
}

export function describeInboundMessage(message: MessageLike): InboundContent {
  const rawType = typeof message.type === "string" ? message.type.toLowerCase() : "unsupported";
  const type = MESSAGE_TYPES.has(rawType.toUpperCase()) ? rawType.toUpperCase() : "UNSUPPORTED";
  const mediaId = (kind: string): string | null => {
    const value = message[kind]?.id;
    return typeof value === "string" ? value : null;
  };
  const mediaMime = (kind: string): string | null => {
    const value = message[kind]?.mime_type;
    return typeof value === "string" ? value : null;
  };

  switch (rawType) {
    case "text":
      return { type: "TEXT", body: cap(message.text?.body, "[Text message]"), mediaId: null, mediaMime: null };
    case "image":
      return {
        type: "IMAGE",
        body: cap(message.image?.caption, "[Image]"),
        mediaId: mediaId("image"),
        mediaMime: mediaMime("image"),
      };
    case "video":
      return {
        type: "VIDEO",
        body: cap(message.video?.caption, "[Video]"),
        mediaId: mediaId("video"),
        mediaMime: mediaMime("video"),
      };
    case "document":
      return {
        type: "DOCUMENT",
        body: cap(message.document?.caption, cap(message.document?.filename, "[Document]")),
        mediaId: mediaId("document"),
        mediaMime: mediaMime("document"),
      };
    case "audio":
      return {
        type: "AUDIO",
        body: message.audio?.voice ? "[Voice message]" : "[Audio]",
        mediaId: mediaId("audio"),
        mediaMime: mediaMime("audio"),
      };
    case "sticker":
      return {
        type: "STICKER",
        body: "[Sticker]",
        mediaId: mediaId("sticker"),
        mediaMime: mediaMime("sticker"),
      };
    case "location": {
      const label = [message.location?.name, message.location?.address].filter(Boolean).join(" — ");
      return { type: "LOCATION", body: label ? "[Location] " + label : "[Location]", mediaId: null, mediaMime: null };
    }
    case "contacts": {
      const contacts = sharedContacts(message);
      const first = contacts[0];
      const detail = first ? [first.name, first.organization, first.phones[0]].filter(Boolean).join(" · ") : "";
      return { type: "CONTACTS", body: detail ? "[Contact] " + detail : "[Contact]", mediaId: null, mediaMime: null };
    }
    case "button":
      return { type: "BUTTON", body: cap(message.button?.text, "[Button reply]"), mediaId: null, mediaMime: null };
    case "interactive": {
      const reply = message.interactive?.button_reply || message.interactive?.list_reply;
      return { type: "INTERACTIVE", body: cap(reply?.title, "[Interactive reply]"), mediaId: null, mediaMime: null };
    }
    case "reaction":
      return {
        type: "REACTION",
        body: message.reaction?.emoji ? "[Reaction] " + message.reaction.emoji : "[Reaction]",
        mediaId: null,
        mediaMime: null,
      };
    case "order":
      return { type: "ORDER", body: "[Order]", mediaId: null, mediaMime: null };
    case "system":
      return { type: "SYSTEM", body: cap(message.system?.body, "[System message]"), mediaId: null, mediaMime: null };
    default:
      return { type: "UNSUPPORTED", body: "[" + (rawType || "Unsupported") + " message]", mediaId: null, mediaMime: null };
  }
}
