import { describe, expect, it } from "vitest";
import {
  CHANNELS,
  CHANNEL_META,
  LEAD_PRIORITIES,
  LEAD_STATUSES,
  builtinSourceId,
  channelLabel,
  isChannel,
  isLeadPriority,
  isLeadStatus,
  leadEventSummary,
  leadTitleFallback,
  mergeTimeline,
  normalizeIdentity,
  parseInboxQuery,
} from "../src/lib/lead-utils";

describe("lead-utils validators", () => {
  it("accepts known channels, statuses and priorities only", () => {
    expect(isChannel("WHATSAPP")).toBe(true);
    expect(isChannel("INDIAMART")).toBe(true);
    expect(isChannel("whatsapp")).toBe(false);
    expect(isChannel("PIGEON")).toBe(false);
    expect(isLeadStatus("QUALIFIED")).toBe(true);
    expect(isLeadStatus("qualified")).toBe(false);
    expect(isLeadPriority("URGENT")).toBe(true);
    expect(isLeadPriority("CRITICAL")).toBe(false);
  });

  it("keeps metadata in sync with the allowed values", () => {
    expect(Object.keys(CHANNEL_META).sort()).toEqual([...CHANNELS].sort());
    expect(LEAD_STATUSES).toContain("WON");
    expect(LEAD_PRIORITIES).toContain("NORMAL");
    expect(channelLabel("META_ADS")).toBe("Meta Ads");
    expect(channelLabel(null)).toBe("Channel");
  });

  it("builds builtin source ids", () => {
    expect(builtinSourceId("WHATSAPP")).toBe("builtin:whatsapp");
    expect(builtinSourceId("META_ADS")).toBe("builtin:meta_ads");
  });
});

describe("normalizeIdentity", () => {
  it("lowercases email addresses", () => {
    expect(normalizeIdentity("EMAIL", "  Sales@Example.COM ")).toBe("sales@example.com");
  });

  it("strips WhatsApp formatting characters", () => {
    expect(normalizeIdentity("WHATSAPP", "+91 98765-43210")).toBe("+919876543210");
  });

  it("only trims other channel ids", () => {
    expect(normalizeIdentity("INDIAMART", " IM-123 ")).toBe("IM-123");
  });
});

describe("parseInboxQuery", () => {
  it("defaults to all when values are missing or invalid", () => {
    expect(parseInboxQuery(new URLSearchParams())).toEqual({
      filter: "all",
      search: "",
      channel: "all",
      status: "all",
      source: "all",
      assignee: "all",
    });
    expect(parseInboxQuery(new URLSearchParams("filter=nope&channel=pigeon&status=bogus"))).toMatchObject({
      filter: "all",
      channel: "all",
      status: "all",
    });
  });

  it("parses valid filters and trims source and assignee", () => {
    const parsed = parseInboxQuery(
      new URLSearchParams("filter=needs_template&channel=indiamart&status=New&source= %20src1 &assignee=user-1&q=steel")
    );
    expect(parsed).toEqual({
      filter: "needs_template",
      search: "steel",
      channel: "INDIAMART",
      status: "NEW",
      source: "src1",
      assignee: "user-1",
    });
  });
});

describe("leadEventSummary", () => {
  it("describes stage, priority and assignee changes", () => {
    expect(leadEventSummary("status", "NEW", "CONTACTED")).toBe("Stage changed from NEW to CONTACTED");
    expect(leadEventSummary("priority", "NORMAL", "HIGH")).toBe("Priority changed from NORMAL to HIGH");
    expect(leadEventSummary("assignee", null, "Priya")).toBe("Assigned to Priya");
    expect(leadEventSummary("assignee", "Priya", null)).toBe("Returned to unassigned");
  });
});

describe("leadTitleFallback", () => {
  it("prefers title, then description, then name, then identifier", () => {
    expect(leadTitleFallback({ title: "  Bulk order  ", description: "desc", contactName: "A", identifier: "1" })).toBe("Bulk order");
    expect(leadTitleFallback({ description: "Needs quote", contactName: "A", identifier: "1" })).toBe("Needs quote");
    expect(leadTitleFallback({ contactName: "Asha", identifier: "1" })).toBe("Asha");
    expect(leadTitleFallback({ identifier: "IM-9" })).toBe("IM-9");
    expect(leadTitleFallback({})).toBe("New lead");
  });
});

describe("mergeTimeline", () => {
  it("merges lead events and messages newest first", () => {
    const events = [
      { id: "e1", type: "LEAD_CREATED", summary: "Created", detail: null, actor: null, actor_name: null, channel: null, created_at: "2026-01-01T10:00:00.000Z" },
      { id: "e2", type: "NOTE", summary: "Note added", detail: "Call later", actor: "u1", actor_name: "Priya", channel: "WHATSAPP", created_at: "2026-01-01T12:00:00.000Z" },
    ] as never[];
    const messages = [
      { id: "m1", direction: "INBOUND", type: "TEXT", body: "Price?", error_message: null, created_at: "2026-01-01T11:00:00.000Z" },
      { id: "m2", direction: "OUTBOUND", type: "TEXT", body: "Sharing now", error_message: null, created_at: "2026-01-01T11:30:00.000Z" },
    ] as never[];
    const timeline = mergeTimeline(events, messages);
    expect(timeline.map((item) => item.id)).toEqual(["e2", "m2", "m1", "e1"]);
    expect(timeline[1]).toMatchObject({ kind: "message", summary: "You: Sharing now", direction: "OUTBOUND" });
    expect(timeline[2]).toMatchObject({ kind: "message", summary: "Price?" });
    expect(timeline[0]).toMatchObject({ kind: "event", detail: "Call later", actor: "Priya" });
  });
});
