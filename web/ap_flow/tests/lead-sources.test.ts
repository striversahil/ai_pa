import { describe, expect, it } from "vitest";
import {
  CUSTOM_SOURCE_PRESETS,
  normalizeCustomItems,
  normalizeLeadSourceMapping,
  parseCustomLead,
  previewCustomPayload,
  readPath,
  stableStringify,
  unwrapPayload,
} from "../src/lib/lead-source-utils";
import { leadDedupeHash } from "../src/lib/lead-source-dedupe";

describe("lead source mapping", () => {
  it("reads dot paths and ignores missing branches", () => {
    const raw = { form_fields: { name: "Asha", email: "asha@example.com" } };
    expect(readPath(raw, "form_fields.name")).toBe("Asha");
    expect(readPath(raw, "form_fields.phone")).toBeUndefined();
    expect(readPath(raw, "nope.deep.path")).toBeUndefined();
  });

  it("keeps only known mapping fields", () => {
    const mapping = normalizeLeadSourceMapping({
      name: " full_name ",
      email: "email",
      unknown: "ignored",
      phone: 123,
    });
    expect(mapping).toEqual({ name: "full_name", email: "email", phone: "123" });
  });
});

describe("payload unwrapping", () => {
  it("unwraps common wrapper objects", () => {
    const wrapped = { data: { name: "Rahul", phone: "9876543210", email: "rahul@example.com" } };
    expect(unwrapPayload(wrapped)).toMatchObject({ name: "Rahul", phone: "9876543210" });
    expect(unwrapPayload({ lead: { name: "Asha" } })).toMatchObject({ name: "Asha" });
  });

  it("normalizes arrays, wrapper lists and single objects", () => {
    expect(normalizeCustomItems([{ name: "A" }, { name: "B" }]).length).toBe(2);
    expect(normalizeCustomItems({ leads: [{ name: "A" }] }).length).toBe(1);
    expect(normalizeCustomItems({ name: "Solo" }).length).toBe(1);
    expect(normalizeCustomItems({ nothing: true }).length).toBe(1);
    expect(normalizeCustomItems(42)).toEqual([]);
  });
});

describe("custom lead parsing", () => {
  it("auto-detects common website form fields", () => {
    const parsed = parseCustomLead(
      {
        name: "Asha Verma",
        phone: "+91 98765 43210",
        email: "ASHA@Example.com",
        company: "Verma Foods",
        message: "Need 500 boxes",
        subject: "Packaging enquiry",
        submission_id: "form-1",
        submitted_at: "2026-12-16T10:00:00Z",
      },
      {}
    );
    expect(parsed.contact).toEqual({
      name: "Asha Verma",
      phone: "+91 98765 43210",
      email: "asha@example.com",
      company: "Verma Foods",
    });
    expect(parsed.title).toBe("Packaging enquiry");
    expect(parsed.description).toBe("Need 500 boxes");
    expect(parsed.externalId).toBe("form-1");
    expect(parsed.occurredAt).toBe("2026-12-16T10:00:00.000Z");
  });

  it("prefers the configured mapping over auto-detection", () => {
    const parsed = parseCustomLead(
      { full_name: "Mapped Name", name: "Wrong Name", email: "mapped@example.com" },
      { name: "full_name" }
    );
    expect(parsed.contact.name).toBe("Mapped Name");
  });

  it("supports the Contact Form 7 preset and first/last names", () => {
    const preset = CUSTOM_SOURCE_PRESETS.find((item) => item.id === "contact-form-7");
    const parsed = parseCustomLead(
      {
        "your-name": "Rahul Shah",
        "your-email": "rahul@biz.in",
        "your-phone": "9876543210",
        "your-subject": "Bulk order",
        "your-message": "Please share pricing",
      },
      preset?.mapping || {}
    );
    expect(parsed.contact.name).toBe("Rahul Shah");
    expect(parsed.contact.email).toBe("rahul@biz.in");
    expect(parsed.title).toBe("Bulk order");

    const split = parseCustomLead({ first_name: "Neha", last_name: "Iyer", email: "neha@example.com" }, {});
    expect(split.contact.name).toBe("Neha Iyer");
  });

  it("reads nested Elementor form_fields", () => {
    const preset = CUSTOM_SOURCE_PRESETS.find((item) => item.id === "elementor");
    const parsed = parseCustomLead(
      {
        form_fields: {
          name: "Elementor Lead",
          email: "elementor@example.com",
          phone: "9000000000",
          message: "Nested message",
        },
      },
      preset?.mapping || {}
    );
    expect(parsed.contact).toMatchObject({
      name: "Elementor Lead",
      email: "elementor@example.com",
      phone: "9000000000",
    });
    expect(parsed.description).toBe("Nested message");
  });

  it("falls back to a useful title and null contact fields", () => {
    const parsed = parseCustomLead({ comment: "Only a comment" }, {});
    expect(parsed.contact.name).toBeNull();
    expect(parsed.contact.email).toBeNull();
    expect(parsed.title).toBe("Only a comment");
    expect(parsed.description).toBe("Only a comment");
  });
});

describe("preview", () => {
  it("returns a normalised preview and warnings", () => {
    const preview = previewCustomPayload({ name: "Asha" }, {});
    expect(preview.ok).toBe(true);
    expect(preview.contact.name).toBe("Asha");
    expect(preview.warnings.join(" ")).toContain("No phone or email detected");
    expect(preview.warnings.join(" ")).toContain("No submission id detected");
  });

  it("rejects non-object payloads", () => {
    expect(previewCustomPayload("nope", {}).ok).toBe(false);
    expect(previewCustomPayload(null, {}).ok).toBe(false);
  });
});

describe("dedupe fingerprint", () => {
  it("is stable across key order and changes with contact or source", () => {
    const first = leadDedupeHash("src_a", { email: "a@b.com", message: "hi", name: "A" }, {});
    const reordered = leadDedupeHash("src_a", { name: "A", message: "hi", email: "a@b.com" }, {});
    expect(first).toBe(reordered);
    expect(leadDedupeHash("src_b", { email: "a@b.com", message: "hi", name: "A" }, {})).not.toBe(first);
    expect(leadDedupeHash("src_a", { email: "c@d.com", message: "hi", name: "C" }, {})).not.toBe(first);
  });

  it("stable stringify sorts object keys", () => {
    expect(stableStringify({ b: 1, a: 2 })).toBe(stableStringify({ a: 2, b: 1 }));
  });
});