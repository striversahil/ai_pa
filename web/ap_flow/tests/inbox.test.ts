import { describe, expect, it } from "vitest";
import { parseInboxCommand } from "../src/lib/inbox-commands";
import {
  describeInboundMessage,
  isWindowOpen,
  mediaFilename,
  previewText,
  sharedContacts,
  sharedLocation,
} from "../src/lib/inbox-utils";

describe("parseInboxCommand", () => {
  it("leaves plain text alone", () => {
    expect(parseInboxCommand("  Hello there  ")).toEqual({ type: "text", body: "Hello there" });
  });

  it("parses intervention with and without a message", () => {
    expect(parseInboxCommand("/intervene")).toEqual({ type: "intervene", body: "" });
    expect(parseInboxCommand("/INTERVENE  On my way ")).toEqual({ type: "intervene", body: "On my way" });
  });

  it("parses release and help", () => {
    expect(parseInboxCommand("/release")).toEqual({ type: "release" });
    expect(parseInboxCommand("/help")).toEqual({ type: "help" });
  });

  it("rejects unknown commands instead of sending them", () => {
    expect(parseInboxCommand("/broadcast hi")).toEqual({ type: "unknown", command: "/broadcast" });
  });
});

describe("isWindowOpen", () => {
  const now = Date.parse("2026-01-01T12:00:00.000Z");

  it("is open before the 24-hour boundary", () => {
    expect(isWindowOpen("2026-01-02T11:59:59.000Z", now)).toBe(true);
  });

  it("is closed at and after the boundary", () => {
    expect(isWindowOpen("2026-01-01T12:00:00.000Z", now)).toBe(false);
    expect(isWindowOpen("2026-01-01T11:59:59.000Z", now)).toBe(false);
  });

  it("treats a missing window as closed", () => {
    expect(isWindowOpen(null, now)).toBe(false);
  });
});

describe("describeInboundMessage", () => {
  it("keeps text messages readable", () => {
    expect(describeInboundMessage({ type: "text", text: { body: "Hi" } })).toEqual({
      type: "TEXT",
      body: "Hi",
      mediaId: null,
      mediaMime: null,
    });
  });

  it("turns media into a readable placeholder", () => {
    expect(
      describeInboundMessage({
        type: "image",
        image: { id: "media_1", mime_type: "image/jpeg", caption: "Look" },
      })
    ).toEqual({ type: "IMAGE", body: "Look", mediaId: "media_1", mediaMime: "image/jpeg" });
  });

  it("handles unknown types without throwing", () => {
    expect(describeInboundMessage({ type: "poll" })).toEqual({
      type: "UNSUPPORTED",
      body: "[poll message]",
      mediaId: null,
      mediaMime: null,
    });
  });

  it("includes shared contact details in the conversation preview", () => {
    const message = {
      type: "contacts",
      contacts: [
        {
          name: { formatted_name: "Neha Kapoor" },
          org: { company: "Northstar" },
          phones: [{ phone: "+91 98765 43210", wa_id: "919876543210" }],
          emails: [{ email: "neha@example.com" }],
        },
      ],
    };
    expect(describeInboundMessage(message)).toEqual({
      type: "CONTACTS",
      body: "[Contact] Neha Kapoor · Northstar · +91 98765 43210",
      mediaId: null,
      mediaMime: null,
    });
  });
});

describe("shared contact and media metadata", () => {
  const contact = {
    name: { formatted_name: "Neha Kapoor" },
    org: { company: "Northstar", title: "Founder" },
    phones: [{ phone: "+91 98765 43210", wa_id: "919876543210" }],
    emails: [{ email: "neha@example.com" }],
  };

  it("extracts names, organizations, phones and emails", () => {
    expect(sharedContacts({ contacts: [contact] })).toEqual([
      {
        name: "Neha Kapoor",
        organization: "Founder · Northstar",
        phones: ["+91 98765 43210"],
        emails: ["neha@example.com"],
      },
    ]);
  });

  it("drops literal null placeholders from Meta", () => {
    expect(
      sharedContacts({
        contacts: [
          {
            name: { formatted_name: "Muskan Sales" },
            org: { company: "null" },
            phones: [{ phone: "+91 98104 31386", wa_id: "919810431386" }],
          },
        ],
      })
    ).toEqual([
      { name: "Muskan Sales", organization: "", phones: ["+91 98104 31386"], emails: [] },
    ]);
  });

  it("survives malformed payloads", () => {
    expect(sharedContacts(null)).toEqual([]);
    expect(sharedContacts({ contacts: "nope" })).toEqual([]);
    expect(sharedLocation({ location: { latitude: "bad" } })).toBeNull();
  });

  it("reads location and document metadata", () => {
    expect(
      sharedLocation({ location: { latitude: 19.07, longitude: 72.87, name: "Office", address: "BKC" } })
    ).toEqual({ latitude: 19.07, longitude: 72.87, name: "Office", address: "BKC" });
    expect(mediaFilename({ document: { filename: "quote.pdf" } })).toBe("quote.pdf");
  });
});

describe("previewText", () => {
  it("collapses whitespace and truncates", () => {
    expect(previewText("Hello   world", 20)).toBe("Hello world");
    expect(previewText("abcdefghij", 5)).toBe("abcd…");
  });
});
