import { describe, expect, it } from "vitest";
import { estimateCost } from "../src/lib/rates";

describe("estimateCost", () => {
  it("uses India marketing rates", () => {
    expect(estimateCost("MARKETING", 1000, "IN")).toBe(12.5);
  });

  it("uses India utility rates", () => {
    expect(estimateCost("UTILITY", 1000, "IN")).toBe(4);
  });

  it("falls back to default market rates", () => {
    expect(estimateCost("UTILITY", 100, "ZZ")).toBe(1.5);
  });

  it("rounds to four decimals", () => {
    expect(estimateCost("MARKETING", 3, "AE")).toBe(0.1032);
  });
});
