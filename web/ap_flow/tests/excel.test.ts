import { describe, expect, it } from "vitest";
import { autoMap, parseSpreadsheet } from "../src/lib/excel";

describe("parseSpreadsheet", () => {
  it("reads a CSV with a header row", async () => {
    const sheet = await parseSpreadsheet(
      Buffer.from("Name,Phone Number,Order\nAarav,+919876543210,ORD-1\nDiya,+919876543211,ORD-2\n"),
      "audience.csv"
    );
    expect(sheet.headers).toEqual(["Name", "Phone Number", "Order"]);
    expect(sheet.totalRows).toBe(2);
    expect(sheet.rows[0]["Phone Number"]).toBe("+919876543210");
  });

  it("finds the header after a preamble", async () => {
    const sheet = await parseSpreadsheet(
      Buffer.from("Exported from CRM\nName,Mobile,Order\nAarav,+919876543210,ORD-1\n"),
      "audience.csv"
    );
    expect(sheet.headers).toEqual(["Name", "Mobile", "Order"]);
    expect(sheet.rows).toHaveLength(1);
  });

  it("rejects unsupported extensions", async () => {
    await expect(parseSpreadsheet(Buffer.from("a,b"), "audience.xls")).rejects.toThrow("xlsx");
  });

  it("rejects an empty file", async () => {
    await expect(parseSpreadsheet(Buffer.from("Name,Phone\n"), "audience.csv")).rejects.toThrow("No data rows");
  });

  it("deduplicates repeated headers", async () => {
    const sheet = await parseSpreadsheet(Buffer.from("Phone,Name,Name\n+919876543210,A,B\n"), "audience.csv");
    expect(sheet.headers).toEqual(["Phone", "Name", "Name (2)"]);
  });
});

describe("autoMap", () => {
  const headers = ["Full Name", "WhatsApp Number", "Order ID", "media_url", "opt_in"];

  it("maps phone, variables and optional columns", () => {
    const mapping = autoMap(headers, ["1", "2"], true);
    expect(mapping.phone).toBe("WhatsApp Number");
    expect(mapping.vars["1"]).toBe("Full Name");
    expect(mapping.vars["2"]).toBe("Order ID");
    expect(mapping.media).toBe("media_url");
    expect(mapping.optIn).toBe("opt_in");
  });

  it("matches named variable headers", () => {
    const mapping = autoMap(["phone", "first_name", "order_id"], ["first_name", "order_id"], false);
    expect(mapping.vars).toEqual({ first_name: "first_name", order_id: "order_id" });
  });

  it("falls back to the first column when no phone header exists", () => {
    const mapping = autoMap(["Contact", "Value"], ["1"], false);
    expect(mapping.phone).toBe("Contact");
    expect(mapping.vars["1"]).toBe("Value");
  });
});
