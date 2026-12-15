import { describe, expect, it } from "vitest";
import { maskPhone, normalizePhone, phoneCountry } from "../src/lib/phone";

describe("normalizePhone", () => {
  it("adds the default country code", () => {
    expect(normalizePhone("9876543210", "IN")).toBe("+919876543210");
  });

  it("keeps an explicit international number", () => {
    expect(normalizePhone("+1 (415) 555-0132", "IN")).toBe("+14155550132");
  });

  it("supports UK national numbers", () => {
    expect(normalizePhone("020 7946 0958", "GB")).toBe("+442079460958");
  });

  it("converts international 00 prefixes", () => {
    expect(normalizePhone("0091 98765 43210", "IN")).toBe("+919876543210");
  });

  it("handles WhatsApp wa_id digits without a plus sign", () => {
    expect(normalizePhone("919876543210", "IN")).toBe("+919876543210");
    expect(normalizePhone("14155550132", "IN")).toBe("+14155550132");
  });

  it("rejects junk and empty input", () => {
    expect(normalizePhone("", "IN")).toBeNull();
    expect(normalizePhone("not-a-phone", "IN")).toBeNull();
    expect(normalizePhone("0000", "IN")).toBeNull();
  });

  it("rejects unsupported default countries", () => {
    expect(normalizePhone("9876543210", "ZZ")).toBeNull();
  });
});

describe("maskPhone", () => {
  it("masks the middle of a number", () => {
    expect(maskPhone("+919876543210")).toBe("+919*****3210");
  });

  it("leaves short values alone", () => {
    expect(maskPhone("123")).toBe("123");
  });
});

describe("phoneCountry", () => {
  it("detects the country", () => {
    expect(phoneCountry("+919876543210")).toBe("IN");
  });
});
