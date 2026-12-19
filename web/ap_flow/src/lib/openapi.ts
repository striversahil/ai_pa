import { API_ROUTES } from "./api-v1/router";
import type { ApiRouteDef } from "./api-v1/types";

function openApiPath(path: string): string {
  return (
    "/api/v1/" +
    path
      .split("/")
      .map((segment) => (segment.startsWith(":") ? "{" + segment.slice(1) + "}" : segment))
      .join("/")
  );
}

function pathParameters(path: string): Array<Record<string, unknown>> {
  return path
    .split("/")
    .filter((segment) => segment.startsWith(":"))
    .map((segment) => ({
      name: segment.slice(1),
      in: "path",
      required: true,
      schema: { type: "string" },
    }));
}

function operationId(route: ApiRouteDef): string {
  return (
    route.method.toLowerCase() +
    "_" +
    route.path.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "")
  );
}

function requestBody(route: ApiRouteDef): Record<string, unknown> | undefined {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(route.method)) return undefined;
  const multipart = route.path === "whatsapp/media" || route.path === "whatsapp/imports";
  if (multipart) {
    return {
      required: true,
      content: {
        "multipart/form-data": {
          schema: {
            type: "object",
            properties: {
              file: { type: "string", format: "binary" },
              templateId: { type: "string" },
            },
          },
        },
      },
    };
  }
  return {
    required: false,
    content: {
      "application/json": {
        schema: { type: "object", additionalProperties: true },
      },
    },
  };
}

function apiOperation(route: ApiRouteDef): Record<string, unknown> {
  const successStatus = route.method === "POST" ? "201" : "200";
  return {
    operationId: operationId(route),
    tags: [route.tag],
    summary: route.summary,
    description:
      (route.description || route.summary) +
      (route.scope === "public"
        ? " Public endpoint (no API key)."
        : " Requires an API key with the `" + route.scope + "` scope."),
    "x-apflow-scope": route.scope,
    security: route.scope === "public" ? [] : [{ bearerAuth: [] }],
    ...(pathParameters(route.path).length > 0 ? { parameters: pathParameters(route.path) } : {}),
    ...(requestBody(route) ? { requestBody: requestBody(route) } : {}),
    responses: {
      [successStatus]: {
        description: "Success",
        content: {
          "application/json": {
            schema:
              route.path.endsWith("/export")
                ? { type: "string" }
                : { $ref: "#/components/schemas/SuccessEnvelope" },
          },
        },
      },
      "400": { $ref: "#/components/responses/BadRequest" },
      "401": { $ref: "#/components/responses/Unauthorized" },
      "403": { $ref: "#/components/responses/Forbidden" },
      "404": { $ref: "#/components/responses/NotFound" },
    },
  };
}

function webhookOperation(
  tag: string,
  summary: string,
  description: string,
  status = "200"
): Record<string, unknown> {
  return {
    tags: [tag],
    summary,
    description,
    security: [],
    requestBody: {
      required: false,
      content: { "application/json": { schema: { type: "object", additionalProperties: true } } },
    },
    responses: {
      [status]: { description: summary },
      "400": { description: "Invalid payload" },
      "401": { description: "Invalid signature or secret" },
    },
  };
}

function publicPaths(): Record<string, Record<string, unknown>> {
  return {
    "/api/openapi.json": {
      get: {
        tags: ["Documentation"],
        summary: "OpenAPI 3.1 specification",
        security: [],
        responses: { "200": { description: "OpenAPI document" } },
      },
    },
    "/api/webhook": {
      get: {
        tags: ["Inbound Webhooks"],
        summary: "Meta webhook verification",
        security: [],
        parameters: [
          { name: "hub.mode", in: "query", schema: { type: "string" } },
          { name: "hub.verify_token", in: "query", schema: { type: "string" } },
          { name: "hub.challenge", in: "query", schema: { type: "string" } },
        ],
        responses: { "200": { description: "Challenge returned" }, "403": { description: "Forbidden" } },
      },
      post: webhookOperation(
        "Inbound Webhooks",
        "Meta combined webhook (WhatsApp messages/statuses, template updates, leadgen)",
        "Legacy combined Meta webhook URL. Signature verified with x-hub-signature-256 when appSecret is configured."
      ),
    },
    "/api/webhooks/whatsapp": {
      get: {
        tags: ["Inbound Webhooks"],
        summary: "Verify the dedicated WhatsApp webhook",
        security: [],
        responses: { "200": { description: "Challenge returned" }, "403": { description: "Forbidden" } },
      },
      post: webhookOperation(
        "Inbound Webhooks",
        "Dedicated WhatsApp webhook",
        "Receives Meta messages, delivery statuses, template status updates and CTWA referrals."
      ),
    },
    "/api/webhooks/meta-leads": {
      get: {
        tags: ["Inbound Webhooks"],
        summary: "Verify the dedicated Meta Lead Ads webhook",
        security: [],
        responses: { "200": { description: "Challenge returned" }, "403": { description: "Forbidden" } },
      },
      post: webhookOperation(
        "Inbound Webhooks",
        "Dedicated Meta Lead Ads webhook",
        "Receives leadgen field changes, fetches the lead from Graph and ingests it as a META_ADS lead."
      ),
    },
    "/api/webhooks/marketplaces/{provider}/{secret}": {
      post: webhookOperation(
        "Inbound Webhooks",
        "Marketplace push webhook",
        "Provider is one of indiamart, tradeindia, alibaba, justdial or generic. Secret is the connector's generated path secret; optional IP allowlist applies.",
        "200"
      ),
    },
    "/api/webhooks/lead-sources/{id}/{secret}": {
      post: webhookOperation(
        "Inbound Webhooks",
        "Custom website form webhook",
        "Per-source secret URL accepting JSON (object, array or wrapped payload) or form-encoded bodies. Dedupe window and optional IP/CORS controls apply."
      ),
    },
    "/api/webhooks/email": {
      post: webhookOperation(
        "Inbound Webhooks",
        "Email provider webhook (dedicated alias)",
        "Same as /api/email/webhook. Authenticate with ?secret=, x-apflow-secret or Authorization: Bearer. Event types: bounce, complaint, unsubscribe, delivered."
      ),
    },
    "/api/webhooks/tracking": {
      post: webhookOperation(
        "Inbound Webhooks",
        "Landing tracking endpoint (dedicated alias)",
        "Same as POST /api/track. Records CLICK, PAGE_VIEW, FORM_SUBMIT, LEAD, WHATSAPP_CLICK and CONVERSION events."
      ),
    },
    "/api/email/webhook": {
      get: {
        tags: ["Inbound Webhooks"],
        summary: "Check the email webhook secret",
        security: [],
        responses: { "200": { description: "Authorized" }, "401": { description: "Unauthorized" } },
      },
      post: webhookOperation(
        "Inbound Webhooks",
        "Email provider webhook",
        "Accepts a single event, an array or { events: [...] } and suppresses bounced/complaining/unsubscribed addresses."
      ),
    },
    "/api/track": {
      post: webhookOperation(
        "Public Tracking",
        "Record a landing page tracking event",
        "Public CORS endpoint. On LEAD or FORM_SUBMIT with contact fields it creates a contact, lead and META_ADS response."
      ),
      options: {
        tags: ["Public Tracking"],
        summary: "CORS preflight for /api/track",
        security: [],
        responses: { "204": { description: "No content" } },
      },
    },
    "/api/track/script": {
      get: {
        tags: ["Public Tracking"],
        summary: "Landing page tracking snippet",
        security: [],
        parameters: [{ name: "slug", in: "query", schema: { type: "string" } }],
        responses: {
          "200": { description: "JavaScript snippet", content: { "application/javascript": { schema: { type: "string" } } } },
        },
      },
    },
    "/api/track/pixel": {
      get: {
        tags: ["Public Tracking"],
        summary: "1x1 tracking pixel",
        security: [],
        responses: {
          "200": { description: "Transparent GIF", content: { "image/gif": { schema: { type: "string", format: "binary" } } } },
        },
      },
    },
    "/t/{slug}": {
      get: {
        tags: ["Public Tracking"],
        summary: "First-party tracking redirect",
        security: [],
        parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "302": { description: "Redirect with forwarded UTM/fbclid parameters and apf_sid" },
          "404": { description: "Tracking link not found or disabled" },
        },
      },
    },
    "/api/media/{id}": {
      get: {
        tags: ["Public Assets"],
        summary: "Serve a stored template media sample",
        security: [],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Media bytes" }, "404": { description: "Not found" } },
      },
    },
    "/api/email/unsubscribe": {
      get: {
        tags: ["Public Email"],
        summary: "Unsubscribe confirmation page (or JSON when Accept: application/json)",
        security: [],
        parameters: [{ name: "token", in: "query", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Unsubscribed" }, "404": { description: "Invalid token" } },
      },
      post: {
        tags: ["Public Email"],
        summary: "RFC 8058 one-click unsubscribe",
        security: [],
        parameters: [{ name: "token", in: "query", schema: { type: "string" } }],
        requestBody: {
          required: false,
          content: {
            "application/x-www-form-urlencoded": {
              schema: { type: "object", properties: { token: { type: "string" } } },
            },
          },
        },
        responses: { "200": { description: "Unsubscribed" }, "404": { description: "Invalid token" } },
      },
    },
  };
}

export function buildOpenApiSpec(): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = publicPaths();
  for (const route of API_ROUTES) {
    const path = openApiPath(route.path);
    paths[path] = paths[path] || {};
    paths[path][route.method.toLowerCase()] = apiOperation(route);
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "ap_flow API",
      version: "0.2.0",
      description:
        "Complete community API for ap_flow: WhatsApp Cloud API messaging and marketing, unified inbox, leads and contacts, lead sources, marketplaces, Meta Ads and tracking, email marketing, admin, and inbound/outbound webhooks.",
    },
    servers: [
      { url: "https://ap-flow.connect-bui2.workers.dev", description: "Production" },
      { url: "http://localhost:8787", description: "Local OpenNext worker" },
    ],
    tags: [
      { name: "System" },
      { name: "API Keys" },
      { name: "Webhooks" },
      { name: "Leads" },
      { name: "Contacts" },
      { name: "Inbox" },
      { name: "WhatsApp" },
      { name: "WhatsApp Templates" },
      { name: "WhatsApp Campaigns" },
      { name: "WhatsApp Imports" },
      { name: "Lead Sources" },
      { name: "Marketplaces" },
      { name: "Meta Ads" },
      { name: "Tracking" },
      { name: "Email" },
      { name: "Schedules" },
      { name: "Inbound Webhooks" },
      { name: "Public Tracking" },
      { name: "Public Assets" },
      { name: "Public Email" },
      { name: "Documentation" },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "apf_live_...",
          description: "Workspace API key created under Settings → API & Webhooks or POST /api/v1/api-keys.",
        },
      },
      schemas: {
        SuccessEnvelope: {
          type: "object",
          properties: {
            data: {},
            meta: { type: "object", additionalProperties: true },
          },
          required: ["data"],
        },
        Error: {
          type: "object",
          required: ["error"],
          properties: {
            error: {
              type: "object",
              required: ["code", "message"],
              properties: {
                code: { type: "string" },
                message: { type: "string" },
                details: {},
              },
            },
          },
        },
        WebhookEvent: {
          type: "object",
          required: ["id", "type", "created_at", "data"],
          properties: {
            id: { type: "string" },
            type: { type: "string" },
            created_at: { type: "string", format: "date-time" },
            data: { type: "object", additionalProperties: true },
          },
        },
        Schedule: {
          type: "object",
          required: ["id", "name", "kind", "schedule_type", "status", "timezone"],
          properties: {
            id: { type: "string" },
            name: { type: "string" },
            kind: {
              type: "string",
              enum: [
                "whatsapp.message",
                "whatsapp.campaign.action",
                "email.campaign.action",
                "ads.status",
                "ads.hierarchy.status",
              ],
            },
            target_id: { type: ["string", "null"] },
            payload: { type: "object", additionalProperties: true },
            schedule_type: { type: "string", enum: ["once", "recurring"] },
            next_run_at: { type: ["string", "null"], format: "date-time" },
            timezone: { type: "string" },
            recurrence: {
              type: ["object", "null"],
              properties: {
                frequency: { type: "string", enum: ["daily", "weekly", "monthly"] },
                interval: { type: "integer", minimum: 1, maximum: 365 },
                time: { type: "string", pattern: "^([01]?\\d|2[0-3]):[0-5]\\d$" },
                weekdays: { type: "array", items: { type: "integer", minimum: 0, maximum: 6 } },
                dayOfMonth: { type: "integer", minimum: 1, maximum: 31 },
              },
            },
            status: {
              type: "string",
              enum: ["SCHEDULED", "RUNNING", "COMPLETED", "FAILED", "CANCELLED", "PAUSED"],
            },
            attempts: { type: "integer" },
            last_error: { type: ["string", "null"] },
            last_run_at: { type: ["string", "null"], format: "date-time" },
            completed_at: { type: ["string", "null"], format: "date-time" },
            created_by: { type: ["string", "null"] },
            created_at: { type: "string", format: "date-time" },
            updated_at: { type: "string", format: "date-time" },
          },
        },
        ScheduleRun: {
          type: "object",
          properties: {
            id: { type: "string" },
            schedule_id: { type: "string" },
            run_at: { type: "string", format: "date-time" },
            started_at: { type: ["string", "null"], format: "date-time" },
            finished_at: { type: ["string", "null"], format: "date-time" },
            status: { type: "string", enum: ["RUNNING", "SUCCESS", "FAILED"] },
            result: { type: "object", additionalProperties: true },
            error: { type: ["string", "null"] },
            created_at: { type: "string", format: "date-time" },
          },
        },
      },
      responses: {
        BadRequest: {
          description: "Invalid request",
          content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
        },
        Unauthorized: {
          description: "Missing or invalid API key",
          content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
        },
        Forbidden: {
          description: "API key lacks required scope",
          content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
        },
        NotFound: {
          description: "Resource not found",
          content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
        },
      },
    },
    security: [{ bearerAuth: [] }],
    paths,
  };
}
