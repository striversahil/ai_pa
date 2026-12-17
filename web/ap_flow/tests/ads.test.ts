import { describe, expect, it } from "vitest";
import {
  buildCtwaCapiPayload,
  buildTrackingDestination,
  deriveConversionEvent,
  extractTrackingParams,
  minorToMajor,
  normalizeAdAccountId,
  normalizeTrackingEvent,
  parseLeadGenData,
  parseReferral,
  toMinorUnits,
  validateAdSetupInput,
} from "../src/lib/ads-utils";
import { buildTrackingScript } from "../src/lib/tracking-script";

describe("Lead Ads payload parsing", () => {
  it("maps standard fields and custom questions into contact + answers", () => {
    const parsed = parseLeadGenData({
      field_data: [
        { name: "full_name", values: ["Asha Verma"] },
        { name: "phone", values: ["+91 98765 43210"] },
        { name: "email", values: ["ASHA@Example.com"] },
        { name: "company_name", values: ["Verma Foods"] },
        { name: "product_interest", values: ["Packaging machine"] },
        { name: "budget_range", values: ["2-5 lakh"] },
      ],
    });
    expect(parsed.name).toBe("Asha Verma");
    expect(parsed.phone).toBe("+91 98765 43210");
    expect(parsed.email).toBe("asha@example.com");
    expect(parsed.company).toBe("Verma Foods");
    expect(parsed.description).toContain("Product interest: Packaging machine");
    expect(parsed.description).toContain("Budget range: 2-5 lakh");
    expect(parsed.customs.product_interest).toBe("Packaging machine");
    expect(parsed.answers.length).toBe(6);
  });

  it("combines first/last name and ignores disclaimer noise", () => {
    const parsed = parseLeadGenData({
      field_data: [
        { name: "first_name", values: ["Rahul"] },
        { name: "last_name", values: ["Shah"] },
        { name: "work_email", values: ["rahul@biz.in"] },
        { name: "custom_disclaimer_responses", values: ["I agree"] },
      ],
    });
    expect(parsed.name).toBe("Rahul Shah");
    expect(parsed.email).toBe("rahul@biz.in");
    expect(parsed.description).toBe("");
  });

  it("handles missing field data", () => {
    expect(parseLeadGenData(null)).toMatchObject({ name: "", phone: "", email: "", description: "" });
    expect(parseLeadGenData({ field_data: "bad" }).answers).toEqual([]);
  });
});

describe("CTWA referral and conversions", () => {
  it("extracts referral attribution", () => {
    const parsed = parseReferral({
      source_url: "https://fb.me/abc",
      source_type: "ad",
      source_id: "120210000000",
      headline: "Get a quote on WhatsApp",
      body: "Chat with our sales team",
      media_type: "image",
      ctwa_clid: "Af7C-ctwa-clid",
    });
    expect(parsed).toMatchObject({
      adId: "120210000000",
      ctwaClid: "Af7C-ctwa-clid",
      headline: "Get a quote on WhatsApp",
      sourceType: "ad",
      mediaType: "image",
    });
    expect(parseReferral({})).toBeNull();
    expect(parseReferral(null)).toBeNull();
  });

  it("builds a business_messaging CAPI event with unix event_time", () => {
    const payload = buildCtwaCapiPayload({
      eventName: "LeadSubmitted",
      eventTime: new Date("2026-12-16T10:00:00.000Z"),
      wabaId: "1310663574585522",
      ctwaClid: "abc",
      eventId: "evt-1",
      value: 1200,
      currency: "inr",
    });
    expect(payload.data).toHaveLength(1);
    const event = payload.data[0];
    expect(event.event_name).toBe("LeadSubmitted");
    expect(event.action_source).toBe("business_messaging");
    expect(event.messaging_channel).toBe("whatsapp");
    expect(event.event_time).toBe(1797415200);
    expect(event.event_id).toBe("evt-1");
    expect(event.user_data).toEqual({
      whatsapp_business_account_id: "1310663574585522",
      ctwa_clid: "abc",
    });
    expect(event.custom_data).toEqual({ currency: "INR", value: 1200 });
  });

  it("maps lead stages to conversion event names", () => {
    expect(deriveConversionEvent("QUALIFIED")).toBe("QualifiedLead");
    expect(deriveConversionEvent("won")).toBe("Purchase");
    expect(deriveConversionEvent("NEW")).toBeNull();
  });
});

describe("ad setup validation", () => {
  const base = {
    mode: "LEAD_FORM",
    campaignName: "Q1 enquiries",
    dailyBudget: 500,
    message: "Talk to our team",
    leadFormId: "123456789",
    countries: "in, ae",
  };

  it("normalises defaults and pauses by default", () => {
    const result = validateAdSetupInput(base);
    expect(result.ok).toBe(true);
    expect(result.value?.status).toBe("PAUSED");
    expect(result.value?.countries).toEqual(["IN", "AE"]);
    expect(result.value?.ageMin).toBe(18);
    expect(result.value?.ageMax).toBe(65);
    expect(result.value?.gender).toBe("ALL");
    expect(result.value?.adSetName).toBe("Q1 enquiries · Ad set");
    expect(result.value?.adName).toBe("Q1 enquiries · Ad");
    expect(result.value?.headline).toBe("Q1 enquiries");
  });

  it("requires lead form for lead ads and destination for landing ads", () => {
    expect(validateAdSetupInput({ ...base, leadFormId: "" })).toMatchObject({ ok: false });
    expect(validateAdSetupInput({ ...base, mode: "LANDING" })).toMatchObject({ ok: false });
    expect(validateAdSetupInput({ ...base, mode: "LANDING", destinationUrl: "https://example.com" }).ok).toBe(true);
    expect(validateAdSetupInput({ ...base, mode: "WHATSAPP", leadFormId: "" }).ok).toBe(true);
  });

  it("rejects bad budgets, age ranges, URLs and modes", () => {
    expect(validateAdSetupInput({ ...base, dailyBudget: 0 }).ok).toBe(false);
    expect(validateAdSetupInput({ ...base, ageMin: 70 }).ok).toBe(false);
    expect(validateAdSetupInput({ ...base, ageMin: 40, ageMax: 20 }).ok).toBe(false);
    expect(validateAdSetupInput({ ...base, mode: "LANDING", destinationUrl: "javascript:alert(1)" }).ok).toBe(false);
    expect(validateAdSetupInput({ ...base, mode: "TV" }).ok).toBe(false);
    expect(validateAdSetupInput(null).ok).toBe(false);
  });

  it("accepts explicit ACTIVE and normalises ids/units", () => {
    const result = validateAdSetupInput({ ...base, status: "active", mode: "WHATSAPP", whatsappPhone: "+91 98765 43210" });
    expect(result.value?.status).toBe("ACTIVE");
    expect(result.value?.whatsappPhone).toBe("919876543210");
    expect(normalizeAdAccountId("act_1234567890")).toBe("1234567890");
    expect(normalizeAdAccountId("abc")).toBe("");
    expect(toMinorUnits(499.5)).toBe(49950);
    expect(minorToMajor(49950)).toBe(499.5);
  });
});

describe("tracking helpers", () => {
  it("normalises event aliases", () => {
    expect(normalizeTrackingEvent("pageview")).toBe("PAGE_VIEW");
    expect(normalizeTrackingEvent("wa-click")).toBe("WHATSAPP_CLICK");
    expect(normalizeTrackingEvent("purchase")).toBe("CONVERSION");
    expect(normalizeTrackingEvent("unknown")).toBeNull();
  });

  it("builds destination URLs preserving existing query params and link defaults", () => {
    const defaults = {
      utm_source: "meta",
      utm_medium: "paid",
      utm_campaign: "winter",
      utm_content: null,
      utm_term: null,
      fbclid: null,
    };
    const incoming = extractTrackingParams(
      new URLSearchParams("utm_source=instagram&utm_content=video1&fbclid=fb.123&extra=keep")
    );
    expect(incoming.utm_source).toBe("instagram");
    expect(incoming.fbclid).toBe("fb.123");
    const url = new URL(
      buildTrackingDestination(
        "https://example.com/landing?ref=site",
        defaults,
        incoming,
        { slug: "abcd2345", sessionId: "sid123" }
      )
    );
    expect(url.searchParams.get("ref")).toBe("site");
    expect(url.searchParams.get("utm_source")).toBe("instagram");
    expect(url.searchParams.get("utm_medium")).toBe("paid");
    expect(url.searchParams.get("utm_campaign")).toBe("winter");
    expect(url.searchParams.get("utm_content")).toBe("video1");
    expect(url.searchParams.get("fbclid")).toBe("fb.123");
    expect(url.searchParams.get("apf_sid")).toBe("sid123");
    expect(url.searchParams.get("apf_link")).toBe("abcd2345");
  });

  it("serves a tracking snippet with the slug and endpoint", () => {
    const script = buildTrackingScript("abc123");
    expect(script).toContain("/api/track/script");
    expect(script).toContain('"abc123"');
    expect(script).toContain("/api/track");
    expect(script).toContain("window.apfTrack");
    expect(script).not.toContain("</script>");
  });
});
