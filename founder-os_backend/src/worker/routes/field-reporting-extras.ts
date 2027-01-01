// routes/field-reporting-extras.ts — region-scoped CSV export + CRM attachment
// reads for field reports. Split from field-reporting.ts (≤400-line rule).
import type { Hono } from "hono";
import type { Bindings } from "../context";
import { writeError } from "../http";
import { requireSales } from "./field-reporting";
import { fieldReportScope } from "../../modules/field-reporting/scope";
import { buildFieldReportCsv } from "../../modules/field-reporting/export";
import {
  listAttachmentsForConsole, readAttachmentForConsole,
} from "../../modules/field-reporting/attachments";

function fail(c: any, e: unknown) {
  return writeError(c, e, "request failed");
}

function safeName(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "field-reports";
}

export function registerFieldReportingExtraRoutes(app: Hono<{ Bindings: Bindings }>): void {
  const exportHandler = async (c: any) => {
    try {
      const me = await requireSales(c);
      const scope = await fieldReportScope(me);
      const out = await buildFieldReportCsv(c.env.DB, scope, {
        region: String(c.req.query("region") ?? ""),
        status: String(c.req.query("status") ?? "all"),
        staffId: String(c.req.query("staffId") ?? ""),
        from: String(c.req.query("from") ?? ""),
        to: String(c.req.query("to") ?? ""),
      });
      const regionPart = out.region && out.region !== "all" ? out.region : "all";
      const filename = safeName(`field-reports-${regionPart}-${new Date().toISOString().slice(0, 10)}.csv`);
      return new Response(out.csv, {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="${filename}"`,
          "cache-control": "no-store",
          "x-report-count": String(out.count),
        },
      });
    } catch (e) { return fail(c, e); }
  };
  app.get("/api/field-reporting/export.csv", exportHandler);
  app.get("/api/field-reporting/export", exportHandler);

  app.get("/api/field-reporting/drafts/:id/attachments", async (c) => {
    try {
      const me = await requireSales(c);
      const scope = await fieldReportScope(me);
      const attachments = await listAttachmentsForConsole(c.env.DB, String(c.req.param("id")), scope);
      return c.json({ attachments });
    } catch (e) { return fail(c, e); }
  });

  app.get("/api/field-reporting/drafts/:id/attachments/:attachmentId", async (c) => {
    try {
      const me = await requireSales(c);
      const scope = await fieldReportScope(me);
      const out = await readAttachmentForConsole(
        c.env.DB, c.env.FIELD_RECEIPTS as any, String(c.req.param("attachmentId")), scope,
        String(c.req.param("id")),
      );
      const name = String(out.name).replace(/["\\\r\n]/g, "");
      const disposition = c.req.query("download") === "1" ? "attachment" : "inline";
      return new Response(out.bytes as any, {
        headers: {
          "content-type": out.mime,
          "content-disposition": `${disposition}; filename="${name}"`,
          "cache-control": "private, max-age=3600",
        },
      });
    } catch (e) { return fail(c, e); }
  });
}
