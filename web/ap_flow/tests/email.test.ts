import { describe, expect, it } from "vitest";
import {
  buildEmailContent,
  buildUnsubscribeHeaders,
  buildUnsubscribeUrl,
  classifySendError,
  computeWarmup,
  extractTxtRecords,
  htmlToText,
  isValidEmail,
  lintEmail,
  normalizeDomain,
  normalizeEmail,
  normalizeEmailSettingsInput,
  normalizeTxtData,
  normalizeWebhookEvent,
} from "../src/lib/email-utils";
import type { EmailConfig } from "../src/lib/email-types";

const config: EmailConfig = {
  fromName: "ap_flow",
  fromEmail: "hello@example.com",
  replyTo: "",
  domain: "example.com",
  dkimSelector: "cf-bounce",
  footerAddress: "ap_flow, Bengaluru, India",
  minuteLimit: 20,
  dailyLimit: 500,
  warmupEnabled: true,
  warmupStartAt: "2026-12-10",
  warmupStartLimit: 20,
  warmupIncrement: 20,
  webhookSecret: "s3cret",
};

describe("email address handling", () => {
  it("normalizes and validates addresses", () => {
    expect(normalizeEmail("  ASHA@Example.com ")).toBe("asha@example.com");
    expect(isValidEmail("asha@example.com")).toBe(true);
    expect(isValidEmail("asha@example")).toBe(false);
    expect(isValidEmail("")).toBe(false);
    expect(isValidEmail("a @example.com")).toBe(false);
    expect(isValidEmail("x".repeat(65) + "@example.com")).toBe(false);
  });

  it("normalizes hostnames and rejects protocols/paths", () => {
    expect(normalizeDomain("HTTPS://Mail.Example.com/path")).toBe("mail.example.com");
    expect(normalizeDomain("example.com:443")).toBe("example.com");
    expect(normalizeDomain("not a domain")).toBe("");
    expect(normalizeDomain("localhost")).toBe("");
  });
});

describe("email content building", () => {
  it("converts html to readable text and strips scripts", () => {
    const text = htmlToText("<style>p{color:red}</style><p>Hello&nbsp;<b>there</b></p><br><p>Bye</p>");
    expect(text).toContain("Hello there");
    expect(text).toContain("Bye");
    expect(text).not.toContain("color:red");
  });

  it("adds preheader, footer address and unsubscribe link to both parts", () => {
    const content = buildEmailContent({
      htmlBody: "<p>Offer inside</p>",
      textBody: "",
      preheader: "Short preview",
      unsubscribeUrl: "https://ap.example.com/api/email/unsubscribe?token=abc",
      footerAddress: "ap_flow, Bengaluru",
    });
    expect(content.html).toContain("Short preview");
    expect(content.html).toContain("ap_flow, Bengaluru");
    expect(content.html).toContain("/api/email/unsubscribe?token=abc");
    expect(content.text).toContain("Unsubscribe: https://ap.example.com/api/email/unsubscribe?token=abc");
  });

  it("generates html from text when html is missing and vice versa", () => {
    const fromText = buildEmailContent({
      htmlBody: "",
      textBody: "Line one\n\nLine two",
      unsubscribeUrl: "https://x.test/u",
    });
    expect(fromText.html).toContain("<p>Line one</p>");
    expect(fromText.html).toContain("<p>Line two</p>");

    const fromHtml = buildEmailContent({
      htmlBody: "<p>Only <em>html</em></p>",
      textBody: "",
      unsubscribeUrl: "https://x.test/u",
    });
    expect(fromHtml.text).toContain("Only html");
  });

  it("builds RFC 8058 one-click headers", () => {
    const url = buildUnsubscribeUrl("https://ap.example.com/", "token-123");
    expect(url).toBe("https://ap.example.com/api/email/unsubscribe?token=token-123");
    const headers = buildUnsubscribeHeaders(url);
    expect(headers["List-Unsubscribe"]).toBe("<" + url + ">");
    expect(headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });
});

describe("content linter", () => {
  it("returns advisory notes without throwing on messy content", () => {
    const warnings = lintEmail({
      subject: "FREE MONEY!!! ACT NOW",
      preheader: "",
      htmlBody: '<p>Click <a href="https://bit.ly/x">here</a></p>',
      textBody: "",
    });
    const codes = warnings.map((warning) => warning.code);
    expect(codes).toContain("subject_caps");
    expect(codes).toContain("subject_punctuation");
    expect(codes).toContain("text_missing");
    expect(codes).toContain("url_shortener");
    expect(codes).toContain("spam_trigger_terms");
    expect(warnings.every((warning) => warning.level === "warning" || warning.level === "info")).toBe(true);
  });

  it("returns no warnings for a tidy email", () => {
    const warnings = lintEmail({
      subject: "Your weekly product update",
      preheader: "Three improvements shipped this week",
      htmlBody: "<p>Here is what changed.</p><p>Read the notes: <a href=\"https://example.com/notes\">notes</a></p>",
      textBody: "Here is what changed. Read the notes: https://example.com/notes",
    });
    expect(warnings).toEqual([]);
  });
});

describe("warmup and throttling", () => {
  it("starts at the day-1 limit and ramps by the increment", () => {
    const day1 = computeWarmup(config, 0, new Date("2026-12-10T09:00:00Z"));
    expect(day1.day).toBe(1);
    expect(day1.todayLimit).toBe(20);
    expect(day1.remainingToday).toBe(20);

    const day3 = computeWarmup(config, 35, new Date("2026-12-12T09:00:00Z"));
    expect(day3.day).toBe(3);
    expect(day3.todayLimit).toBe(60);
    expect(day3.sentToday).toBe(35);
    expect(day3.remainingToday).toBe(25);
  });

  it("never exceeds the daily cap and reports zero remaining when full", () => {
    const state = computeWarmup(config, 500, new Date("2027-06-01T09:00:00Z"));
    expect(state.todayLimit).toBe(500);
    expect(state.remainingToday).toBe(0);
    expect(state.minuteLimit).toBe(20);
  });

  it("uses the full daily cap when warmup is disabled", () => {
    const state = computeWarmup({ ...config, warmupEnabled: false }, 10, new Date("2026-12-12T09:00:00Z"));
    expect(state.todayLimit).toBe(500);
    expect(state.remainingToday).toBe(490);
  });
});

describe("send error classification", () => {
  it("separates retryable, config and recipient failures", () => {
    expect(classifySendError({ code: "E_RATE_LIMIT_EXCEEDED", message: "slow down" }).kind).toBe("retry");
    expect(classifySendError({ code: "E_EMAIL_SENDING_NOT_READY", message: "warming" }).kind).toBe("retry");
    expect(classifySendError({ code: "E_SENDER_DOMAIN_NOT_AVAILABLE", message: "no domain" }).kind).toBe("config");
    expect(classifySendError({ code: "E_BINDING_MISSING", message: "no binding" }).kind).toBe("config");
    const suppressed = classifySendError({ code: "E_RECIPIENT_SUPPRESSED", message: "blocked" });
    expect(suppressed.kind).toBe("recipient");
    expect(suppressed.suppress).toBe(true);
    const bounced = classifySendError({ code: "E_DELIVERY_FAILED", message: "mailbox full" });
    expect(bounced.suppress).toBe(true);
    expect(classifySendError(new Error("boom")).kind).toBe("recipient");
  });
});

describe("provider webhook normalization", () => {
  it("maps provider event names into internal types", () => {
    expect(normalizeWebhookEvent({ email: "A@B.com", type: "bounce" })).toMatchObject({
      email: "a@b.com",
      type: "BOUNCE",
    });
    expect(normalizeWebhookEvent({ recipient: "c@d.com", event: "spam" })?.type).toBe("COMPLAINT");
    expect(normalizeWebhookEvent({ to: "e@f.com", eventType: "unsubscribe" })?.type).toBe("UNSUBSCRIBE");
    expect(normalizeWebhookEvent({ email: "g@h.com", type: "delivered" })?.type).toBe("DELIVERED");
  });

  it("rejects unknown types and invalid addresses", () => {
    expect(normalizeWebhookEvent({ email: "a@b.com", type: "opened" })).toBeNull();
    expect(normalizeWebhookEvent({ email: "nope", type: "bounce" })).toBeNull();
    expect(normalizeWebhookEvent(null)).toBeNull();
  });

  it("keeps campaign and message context when provider sends it", () => {
    const event = normalizeWebhookEvent({
      email: "lead@example.com",
      type: "hard_bounce",
      campaignId: "cmp-1",
      messageId: "msg-9",
      reason: "550 mailbox unavailable",
    });
    expect(event).toMatchObject({
      campaignId: "cmp-1",
      messageId: "msg-9",
      reason: "550 mailbox unavailable",
    });
  });
});

describe("DNS TXT parsing", () => {
  it("joins quoted TXT chunks and unescapes", () => {
    expect(normalizeTxtData('"v=spf1 include:_spf.mx.cloudflare.net ~all"')).toBe(
      "v=spf1 include:_spf.mx.cloudflare.net ~all"
    );
    expect(normalizeTxtData('"part-one" "part-two"')).toBe("part-onepart-two");
    expect(normalizeTxtData("v=DMARC1; p=none;")).toBe("v=DMARC1; p=none;");
  });

  it("extracts only TXT answers", () => {
    const records = extractTxtRecords([
      { type: 16, data: '"v=spf1 -all"' },
      { type: 1, data: "1.2.3.4" },
      { type: 16, data: '"v=DKIM1; p=abc"' },
    ]);
    expect(records).toEqual(["v=spf1 -all", "v=DKIM1; p=abc"]);
  });
});

describe("email settings normalization", () => {
  it("validates sender fields, domain and clamps limits", () => {
    const next = normalizeEmailSettingsInput(
      {
        fromEmail: "TEAM@Example.com",
        domain: "https://Example.com/",
        dkimSelector: "CF-Bounce",
        minuteLimit: 9999,
        dailyLimit: 0,
        warmupStartLimit: 5000,
        warmupIncrement: -10,
        warmupStartAt: "2026-12-01",
      },
      config,
      new Date("2026-12-16T00:00:00Z")
    );
    expect(next.fromEmail).toBe("team@example.com");
    expect(next.domain).toBe("example.com");
    expect(next.dkimSelector).toBe("cf-bounce");
    expect(next.minuteLimit).toBe(300);
    expect(next.dailyLimit).toBe(1);
    expect(next.warmupStartLimit).toBe(1);
    expect(next.warmupIncrement).toBe(1);
    expect(next.warmupStartAt).toBe("2026-12-01");
  });

  it("rejects invalid inputs with clear messages", () => {
    expect(() => normalizeEmailSettingsInput({ fromEmail: "bad" }, config)).toThrow(/From email/);
    expect(() => normalizeEmailSettingsInput({ replyTo: "bad" }, config)).toThrow(/Reply-to/);
    expect(() => normalizeEmailSettingsInput({ domain: "http://bad_domain" }, config)).toThrow(/Sending domain/);
    expect(() => normalizeEmailSettingsInput({ dkimSelector: "bad selector!" }, config)).toThrow(/DKIM selector/);
    expect(() => normalizeEmailSettingsInput({ warmupStartAt: "16-12-2026" }, config)).toThrow(/YYYY-MM-DD/);
  });
});
