import { describe, expect, it } from "vitest";
import {
  MARKETPLACE_PROVIDERS,
  isMarketplaceProvider,
  marketplaceInfo,
  marketplaceProviderBySource,
} from "../src/lib/marketplace-catalog";
import {
  extractListingRows,
  parseGenericLead,
  parseIndiaMartLead,
  parseJustDialLead,
  parseLooseDate,
  parseMarketplaceLead,
  parseTradeIndiaLead,
  readPullError,
} from "../src/lib/marketplace-parsers";
import {
  buildPullUrl,
  computePullWindow,
  ipMatchesAllowed,
  istDateParts,
  parseAllowedIps,
} from "../src/lib/marketplace-request";

describe("marketplace catalog", () => {
  it("registers IndiaMART, TradeIndia, Alibaba, JustDial and a generic bridge", () => {
    expect(MARKETPLACE_PROVIDERS.map((item) => item.id)).toEqual([
      "indiamart",
      "tradeindia",
      "alibaba",
      "justdial",
      "generic",
    ]);
    expect(isMarketplaceProvider("indiamart")).toBe(true);
    expect(isMarketplaceProvider("facebook")).toBe(false);
    expect(marketplaceInfo("indiamart").modes).toEqual(["PUSH", "PULL"]);
    expect(marketplaceInfo("tradeindia").modes).toEqual(["PULL"]);
    expect(marketplaceInfo("alibaba").approvalGated).toBe(true);
    expect(marketplaceProviderBySource("builtin:other")?.id).toBe("generic");
    expect(marketplaceProviderBySource("builtin:whatsapp")).toBeNull();
  });
});

describe("provider parsers", () => {
  it("maps IndiaMART fields and query type labels", () => {
    const lead = parseIndiaMartLead({
      UNIQUE_QUERY_ID: "IM-9001",
      QUERY_TYPE: "B",
      QUERY_PRODUCT_NAME: "Hydraulic Press",
      QUERY_MESSAGE: "Need 20 units in Pune",
      SENDER_NAME: "Ritu Traders",
      SENDER_MOBILE: "+91 98765 43210",
      SENDER_EMAIL: "RITU@Example.com",
      SENDER_COMPANY: "Ritu Traders Pvt Ltd",
      QUERY_TIME: "07-12-202109:00:00",
    });
    expect(lead.externalId).toBe("IM-9001");
    expect(lead.title).toBe("Hydraulic Press");
    expect(lead.description).toBe("Need 20 units in Pune");
    expect(lead.contact.name).toBe("Ritu Traders");
    expect(lead.contact.phone).toBe("+91 98765 43210");
    expect(lead.contact.email).toBe("RITU@Example.com");
    expect(lead.contact.company).toBe("Ritu Traders Pvt Ltd");
    expect(lead.occurredAt).toBe("2021-12-07T09:00:00.000Z");
    expect(lead.payload.provider).toBe("indiamart");
    expect(lead.payload.UNIQUE_QUERY_ID).toBe("IM-9001");
  });

  it("uses IndiaMART query type and category when there is no product name", () => {
    const lead = parseIndiaMartLead({
      UNIQUE_QUERY_ID: "IM-9002",
      QUERY_TYPE: "WA",
      QUERY_MCAT_NAME: "Industrial Pumps",
      SENDER_NAME: "IndiaMART Buyer",
      SENDER_MOBILE: "9876543210",
      SENDER_CITY: "Surat",
      SENDER_STATE: "Gujarat",
    });
    expect(lead.title).toBe("WhatsApp enquiry · Industrial Pumps");
    expect(lead.description).toBe("Surat, Gujarat");
  });

  it("maps TradeIndia My Inquiry fields", () => {
    const lead = parseTradeIndiaLead({
      rfi_id: "TI-77",
      subject: "Packaging boxes",
      product_name: "Corrugated Boxes",
      message: "Looking for 5000 pcs",
      sender_name: "Meera Shah",
      sender_mobile: "919876543210",
      sender_email: "meera@example.com",
      sender_co: "Meera Foods",
      inquiry_date: "08-12-2026",
    });
    expect(lead.externalId).toBe("TI-77");
    expect(lead.title).toBe("Packaging boxes");
    expect(lead.description).toBe("Corrugated Boxes\nLooking for 5000 pcs");
    expect(lead.contact.name).toBe("Meera Shah");
    expect(lead.contact.phone).toBe("919876543210");
    expect(lead.contact.company).toBe("Meera Foods");
    expect(lead.occurredAt).toBe("2026-12-08T00:00:00.000Z");
  });

  it("maps Alibaba, JustDial and generic payloads", () => {
    const alibaba = parseMarketplaceLead("alibaba", {
      enquiryId: "AL-1",
      inquirySubject: "Steel pipes",
      message: "Need quote",
      buyerName: "Omar",
      phone: "+971501234567",
      companyName: "Gulf Trading",
    });
    expect(alibaba.externalId).toBe("AL-1");
    expect(alibaba.title).toBe("Steel pipes");
    expect(alibaba.contact.name).toBe("Omar");

    const justdial = parseJustDialLead({
      lead_id: "JD-5",
      query: "AC repair",
      customer_name: "Karan",
      mobile: "9988776655",
      email: "karan@example.com",
      date: "2026-12-15T10:00:00Z",
    });
    expect(justdial.externalId).toBe("JD-5");
    expect(justdial.title).toBe("AC repair");
    expect(justdial.contact.phone).toBe("9988776655");
    expect(justdial.occurredAt).toBe("2026-12-15T10:00:00.000Z");

    const first = parseGenericLead({ name: "Asha", phone: "9000000001", product: "LED lights" });
    const second = parseMarketplaceLead("generic", { name: "Asha", phone: "9000000001", product: "LED lights" });
    expect(first.externalId).toMatch(/^fp-/);
    expect(second.externalId).toBe(first.externalId);
    expect(first.title).toBe("LED lights");
  });

  it("rejects empty payloads", () => {
    expect(() => parseGenericLead({})).toThrow(/no contact or enquiry/i);
    expect(() => parseMarketplaceLead("generic", "not an object")).toThrow(/JSON object/i);
  });
});

describe("date and response helpers", () => {
  it("parses IndiaMART, ISO and epoch dates", () => {
    expect(parseLooseDate("07-12-2021 09:00:00")).toBe("2021-12-07T09:00:00.000Z");
    expect(parseLooseDate("07-12-202109:00:00")).toBe("2021-12-07T09:00:00.000Z");
    expect(parseLooseDate("07-Dec-2021")).toBe("2021-12-07T00:00:00.000Z");
    expect(parseLooseDate("2024-01-02T03:04:05.000Z")).toBe("2024-01-02T03:04:05.000Z");
    expect(parseLooseDate(Date.UTC(2024, 0, 1) / 1000)).toBe("2024-01-01T00:00:00.000Z");
    expect(parseLooseDate("not a date")).toBeNull();
  });

  it("extracts listing rows from pull response wrappers", () => {
    const row = { UNIQUE_QUERY_ID: "IM-1", SENDER_MOBILE: "9876543210" };
    expect(extractListingRows({ CODE: 200, RESPONSE: [row] })).toEqual([row]);
    expect(extractListingRows([row])).toEqual([row]);
    expect(extractListingRows({ data: { inquiries: [row] } })).toEqual([row]);
    expect(extractListingRows({ rfi_id: "TI-1", sender_mobile: "9000000000" })).toHaveLength(1);
    expect(extractListingRows({ CODE: 204, RESPONSE: [] })).toEqual([]);
  });

  it("reads IndiaMART error codes but treats empty 204 as no leads", () => {
    expect(readPullError({ CODE: 200, STATUS: "SUCCESS", RESPONSE: [] })).toBeNull();
    expect(readPullError({ CODE: 204, STATUS: "FAILURE", MESSAGE: "There are no leads" })).toBeNull();
    expect(readPullError({ CODE: 429, STATUS: "FAILURE", MESSAGE: "Too Many Requests" })).toBe("Too Many Requests");
    expect(readPullError({ success: false, message: "Something failed" })).toBe("Something failed");
    expect(readPullError({ success: false, message: "No leads in range" })).toBeNull();
  });
});

describe("request helpers", () => {
  it("validates IP allowlists and CIDR matching", () => {
    const parsed = parseAllowedIps("203.0.113.10\n203.0.113.0/24, 2001:db8::/32\nbad-ip");
    expect(parsed.entries).toEqual(["203.0.113.10", "203.0.113.0/24", "2001:db8::/32"]);
    expect(parsed.invalid).toEqual(["bad-ip"]);
    expect(ipMatchesAllowed("203.0.113.10", ["203.0.113.0/24"])).toBe(true);
    expect(ipMatchesAllowed("203.0.114.10", ["203.0.113.0/24"])).toBe(false);
    expect(ipMatchesAllowed("203.0.113.10", ["::ffff:203.0.113.10"])).toBe(true);
    expect(ipMatchesAllowed("198.51.100.7", [])).toBe(true);
  });

  it("formats IST dates for provider pull URLs", () => {
    const parts = istDateParts(new Date("2026-01-01T03:30:00.000Z"));
    expect(parts).toEqual({
      date: "01-01-2026",
      dateTime: "01-01-202609:00:00",
      isoDate: "2026-01-01",
    });

    const start = new Date("2026-01-01T03:30:00.000Z");
    const end = new Date("2026-01-02T03:30:00.000Z");
    const indiaUrl = new URL(buildPullUrl("indiamart", { crmKey: "abc+def=" }, { start, end }) || "");
    expect(indiaUrl.origin + indiaUrl.pathname).toBe("https://mapi.indiamart.com/wservce/crm/crmListing/v2/");
    expect(indiaUrl.searchParams.get("glusr_crm_key")).toBe("abc+def=");
    expect(indiaUrl.searchParams.get("start_time")).toBe("01-01-202609:00:00");
    expect(indiaUrl.searchParams.get("end_time")).toBe("02-01-202609:00:00");

    const tradeUrl = new URL(
      buildPullUrl("tradeindia", { userId: "u1", profileId: "p2", apiKey: "k3" }, { start, end }) || ""
    );
    expect(tradeUrl.origin + tradeUrl.pathname).toBe("https://www.tradeindia.com/utils/my_inquiry.html");
    expect(tradeUrl.searchParams.get("userid")).toBe("u1");
    expect(tradeUrl.searchParams.get("profile_id")).toBe("p2");
    expect(tradeUrl.searchParams.get("key")).toBe("k3");
    expect(tradeUrl.searchParams.get("from_date")).toBe("01-01-2026");
    expect(tradeUrl.searchParams.get("to_date")).toBe("02-01-2026");
    expect(buildPullUrl("generic", {}, { start, end })).toBeNull();
  });

  it("computes cursor windows capped at max per-call range and 365-day history", () => {
    const now = new Date("2026-12-16T12:00:00.000Z");
    const fresh = computePullWindow({ now, backfillDays: 2, maxWindowDays: 7, overlapMinutes: 5 });
    expect(fresh?.start.toISOString()).toBe("2026-12-14T12:00:00.000Z");
    expect(fresh?.end.toISOString()).toBe("2026-12-16T12:00:00.000Z");
    expect(fresh?.cursorAfter.toISOString()).toBe("2026-12-16T11:55:00.000Z");

    const backfill = computePullWindow({
      now,
      cursor: "2026-12-01T00:00:00.000Z",
      maxWindowDays: 7,
      overlapMinutes: 5,
    });
    expect(backfill?.start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(backfill?.end.toISOString()).toBe("2026-12-08T00:00:00.000Z");
    expect(backfill?.cursorAfter.toISOString()).toBe("2026-12-07T23:55:00.000Z");

    const clamped = computePullWindow({
      now,
      cursor: "2024-01-01T00:00:00.000Z",
      maxWindowDays: 7,
    });
    expect(clamped?.start.toISOString()).toBe("2025-12-16T12:00:00.000Z");
    expect(clamped?.end.toISOString()).toBe("2025-12-23T12:00:00.000Z");

    const recent = computePullWindow({
      now,
      lastSyncedAt: "2026-12-16T11:50:00.000Z",
      overlapMinutes: 5,
      maxWindowDays: 7,
    });
    expect(recent?.start.toISOString()).toBe("2026-12-16T11:45:00.000Z");
    expect(recent?.end.toISOString()).toBe("2026-12-16T12:00:00.000Z");
    expect(recent?.cursorAfter.toISOString()).toBe("2026-12-16T11:55:00.000Z");
  });
});
