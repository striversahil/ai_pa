import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { API_ROUTES } from "../src/lib/api-v1/router";
import { buildOpenApiSpec } from "../src/lib/openapi";
import { signWebhookPayload } from "../src/lib/webhook-events";
import { API_SCOPES } from "../src/lib/api-scopes";
import { WEBHOOK_EVENT_TYPES } from "../src/lib/webhook-event-types";

describe("API foundation", () => {
  it("defines scoped API key scopes and webhook events", () => {
    expect(API_SCOPES).toContain("whatsapp:send");
    expect(API_SCOPES).toContain("admin");
    expect(WEBHOOK_EVENT_TYPES).toContain("lead.created");
    expect(WEBHOOK_EVENT_TYPES).toContain("message.inbound");
  });

  it("signs outbound webhook payloads deterministically", () => {
    const body = JSON.stringify({ id: "evt_1", type: "lead.created", data: {} });
    const signature = signWebhookPayload("whsec_test", body, "1766148900");
    const expected = "sha256=" + createHmac("sha256", "whsec_test").update("1766148900." + body).digest("hex");
    expect(signature).toBe(expected);
  });

  it("documents every v1 route in the OpenAPI 3.1 spec", () => {
    const spec = buildOpenApiSpec() as {
      openapi: string;
      paths: Record<string, Record<string, unknown>>;
    };
    expect(spec.openapi).toBe("3.1.0");
    for (const route of API_ROUTES) {
      const path =
        "/api/v1/" +
        route.path
          .split("/")
          .map((segment) => (segment.startsWith(":") ? "{" + segment.slice(1) + "}" : segment))
          .join("/");
      expect(spec.paths[path], "missing path " + path).toBeTruthy();
      const operation = spec.paths[path][route.method.toLowerCase()] as {
        "x-apflow-scope"?: string;
        summary?: string;
      };
      expect(operation, "missing operation " + route.method + " " + path).toBeTruthy();
      expect(operation["x-apflow-scope"]).toBe(route.scope);
      expect(operation.summary).toBe(route.summary);
    }
  });

  it("documents dedicated inbound webhook and public endpoints", () => {
    const spec = buildOpenApiSpec() as { paths: Record<string, Record<string, unknown>> };
    const expected: Array<[string, string]> = [
      ["/api/webhook", "post"],
      ["/api/webhooks/whatsapp", "post"],
      ["/api/webhooks/meta-leads", "post"],
      ["/api/webhooks/marketplaces/{provider}/{secret}", "post"],
      ["/api/webhooks/lead-sources/{id}/{secret}", "post"],
      ["/api/webhooks/email", "post"],
      ["/api/email/webhook", "post"],
      ["/api/track", "post"],
      ["/api/track/script", "get"],
      ["/api/track/pixel", "get"],
      ["/t/{slug}", "get"],
      ["/api/media/{id}", "get"],
      ["/api/email/unsubscribe", "get"],
      ["/api/email/unsubscribe", "post"],
      ["/api/openapi.json", "get"],
    ];
    for (const [path, method] of expected) {
      expect(spec.paths[path]?.[method], "missing " + method + " " + path).toBeTruthy();
    }
  });

  it("covers WhatsApp direct endpoints in the spec", () => {
    const spec = buildOpenApiSpec() as { paths: Record<string, Record<string, unknown>> };
    for (const path of [
      "/api/v1/whatsapp/messages",
      "/api/v1/whatsapp/messages/text",
      "/api/v1/whatsapp/messages/template",
      "/api/v1/whatsapp/messages/media",
      "/api/v1/whatsapp/messages/interactive",
      "/api/v1/whatsapp/messages/location",
      "/api/v1/whatsapp/messages/contacts",
      "/api/v1/whatsapp/messages/reaction",
      "/api/v1/whatsapp/messages/read",
      "/api/v1/whatsapp/media",
      "/api/v1/whatsapp/window",
    ]) {
      expect(spec.paths[path], "missing " + path).toBeTruthy();
    }
  });
});
