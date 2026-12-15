import { describe, expect, it } from "vitest";
import {
  buildCreatePayload,
  buildSendComponents,
  extractVariables,
  previewBody,
  validateTemplateInput,
  type TemplateInput,
} from "../src/lib/template-payload";
import type { TemplateRecord } from "../src/lib/types";

function input(overrides: Partial<TemplateInput> = {}): TemplateInput {
  return {
    name: "order_shipped",
    language: "en_US",
    category: "UTILITY",
    header_type: "NONE",
    body_text: "Hi {{1}}, your order {{2}} has shipped and will arrive soon.",
    footer_text: "Reply STOP to opt out",
    buttons: [],
    samples: { "1": "Aarav", "2": "ORD-1042" },
    ...overrides,
  };
}

function record(overrides: Partial<TemplateRecord> = {}): TemplateRecord {
  return {
    id: "tpl_1",
    meta_id: "meta_1",
    name: "order_shipped",
    language: "en_US",
    category: "UTILITY",
    header_type: "IMAGE",
    header_text: null,
    header_media_url: "https://cdn.example.com/order.jpg",
    body_text: "Hi {{1}}, your order {{2}} has shipped.",
    footer_text: null,
    buttons: [],
    samples: { "1": "Aarav", "2": "ORD-1042" },
    status: "APPROVED",
    rejection_reason: null,
    quality: "GREEN",
    submitted_at: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("extractVariables", () => {
  it("deduplicates and preserves order", () => {
    expect(extractVariables("Hi {{1}}, {{ 2 }} and {{1}}")).toEqual(["1", "2"]);
  });

  it("supports named variables", () => {
    expect(extractVariables("Hello {{first_name}}, order {{order_id}}")).toEqual(["first_name", "order_id"]);
  });

  it("ignores malformed braces", () => {
    expect(extractVariables("Hi {{ }}, {{bad-key}} and {{ok}}")).toEqual(["ok"]);
  });
});

describe("validateTemplateInput", () => {
  it("accepts a clean numbered template", () => {
    expect(validateTemplateInput(input())).toEqual([]);
  });

  it("rejects out-of-order numbered variables", () => {
    const errors = validateTemplateInput(input({ body_text: "Hi {{2}}, your order {{1}} has shipped.", samples: { "1": "A", "2": "B" } }));
    expect(errors.some((error) => error.includes("run in order"))).toBe(true);
  });

  it("rejects mixed named and numbered variables", () => {
    const errors = validateTemplateInput(input({ body_text: "Hi {{1}}, order {{order_id}} has shipped.", samples: { "1": "A", order_id: "B" } }));
    expect(errors.some((error) => error.includes("not both"))).toBe(true);
  });

  it("requires sample values", () => {
    const errors = validateTemplateInput(input({ samples: {} }));
    expect(errors.some((error) => error.includes("sample value"))).toBe(true);
  });

  it("requires HTTPS media headers", () => {
    const errors = validateTemplateInput(input({ header_type: "IMAGE", header_media_url: "http://insecure.example.com/a.jpg" }));
    expect(errors.some((error) => error.includes("HTTPS"))).toBe(true);
  });

  it("enforces button limits and labels", () => {
    const errors = validateTemplateInput(
      input({
        buttons: [
          { type: "URL", text: "", url: "http://example.com" },
          { type: "URL", text: "Two", url: "https://example.com" },
          { type: "URL", text: "Three", url: "https://example.com" },
          { type: "PHONE_NUMBER", text: "Call", phone_number: "abc" },
          { type: "PHONE_NUMBER", text: "Call again", phone_number: "+919876543210" },
        ],
      })
    );
    expect(errors.some((error) => error.includes("At most 2 URL"))).toBe(true);
    expect(errors.some((error) => error.includes("At most 1 phone"))).toBe(true);
    expect(errors.some((error) => error.includes("valid HTTPS URL"))).toBe(true);
  });

  it("rejects overly long bodies and footers", () => {
    const errors = validateTemplateInput(input({ body_text: "a".repeat(1025), footer_text: "b".repeat(61) }));
    expect(errors.some((error) => error.includes("1,024"))).toBe(true);
    expect(errors.some((error) => error.includes("Footer"))).toBe(true);
  });
});

describe("buildCreatePayload", () => {
  it("builds a positional payload with examples", () => {
    const payload = buildCreatePayload(input());
    expect(payload.parameter_format).toBe("positional");
    const body = (payload.components as Array<Record<string, unknown>>).find((component) => component.type === "BODY");
    expect(body?.example).toEqual({ body_text: [["Aarav", "ORD-1042"]] });
  });

  it("builds a named payload", () => {
    const payload = buildCreatePayload(
      input({ body_text: "Hi {{first_name}}, your order {{order_id}} has shipped.", samples: { first_name: "Aarav", order_id: "ORD-1" } })
    );
    expect(payload.parameter_format).toBe("named");
  });

  it("includes a media header handle", () => {
    const payload = buildCreatePayload(input({ header_type: "IMAGE", header_media_url: "https://cdn.example.com/a.jpg" }), "handle_123");
    const header = (payload.components as Array<Record<string, unknown>>).find((component) => component.type === "HEADER");
    expect(header).toMatchObject({ format: "IMAGE", example: { header_handle: ["handle_123"] } });
  });
});

describe("buildSendComponents", () => {
  it("adds a media header and body parameters", () => {
    const components = buildSendComponents(record(), { "1": "Aarav", "2": "ORD-9" }, null) as Array<Record<string, unknown>>;
    expect(components[0]).toMatchObject({ type: "header", parameters: [{ type: "image", image: { link: "https://cdn.example.com/order.jpg" } }] });
    expect(components[1]).toMatchObject({ type: "body", parameters: [{ type: "text", text: "Aarav" }, { type: "text", text: "ORD-9" }] });
  });

  it("uses per-recipient media and named parameter names", () => {
    const components = buildSendComponents(
      record({ header_type: "NONE", body_text: "Hi {{first_name}}, order {{order_id}} is ready.", samples: {} }),
      { first_name: "Aarav", order_id: "ORD-9" },
      null
    ) as Array<Record<string, unknown>>;
    expect(components).toHaveLength(1);
    const body = components[0] as { parameters: Array<Record<string, unknown>> };
    expect(body.parameters[0].parameter_name).toBe("first_name");
  });
});

describe("previewBody", () => {
  it("replaces variables with samples", () => {
    expect(previewBody("Hi {{1}}, order {{2}}", { "1": "Aarav", "2": "ORD-1" })).toBe("Hi Aarav, order ORD-1");
  });
});
