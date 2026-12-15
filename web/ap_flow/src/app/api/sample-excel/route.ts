import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { getCurrentUser } from "@/lib/auth";
import { one } from "@/lib/db";
import { extractVariables } from "@/lib/template-payload";
import type { TemplateRecord } from "@/lib/types";

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const templateId = new URL(request.url).searchParams.get("templateId");
  let variables = ["1", "2"];
  if (templateId) {
    const template = await one<TemplateRecord>("SELECT * FROM templates WHERE id = $1", [templateId]);
    if (template) variables = extractVariables(template.body_text);
  }
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ap_flow";
  const sheet = workbook.addWorksheet("Recipients");
  const columns: Array<{ header: string; key: string; width: number }> = [
    { header: "phone", key: "phone", width: 22 },
    ...variables.map((variable, index) => ({
      header: "var_" + (index + 1),
      key: "var_" + (index + 1),
      width: 24,
    })),
    { header: "media_url", key: "media_url", width: 42 },
    { header: "opt_in", key: "opt_in", width: 12 },
    { header: "external_id", key: "external_id", width: 18 },
  ];
  sheet.columns = columns;
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0B1220" } };
  sheet.getRow(1).height = 24;
  const names = ["Aarav", "Meera", "Rohan", "Ananya", "Kabir", "Ishita"];
  for (let index = 0; index < 12; index += 1) {
    const row: Record<string, string> = {
      phone: "+9198765" + String(10000 + index),
      media_url: "",
      opt_in: "yes",
      external_id: "EXT-" + String(1001 + index),
    };
    variables.forEach((variable, position) => {
      row["var_" + (position + 1)] = position === 0 ? names[index % names.length] : "SAMPLE-" + (index + 1);
    });
    sheet.addRow(row);
  }
  sheet.autoFilter = { from: "A1", to: String.fromCharCode(64 + columns.length) + "1" };
  const guide = workbook.addWorksheet("How to use");
  guide.columns = [
    { header: "Column", key: "column", width: 20 },
    { header: "What to put there", key: "note", width: 84 },
  ];
  guide.getRow(1).font = { bold: true };
  guide.addRow({ column: "phone", note: "Recipient number. E.164 is best. Local numbers use your default country (India by default)." });
  guide.addRow({ column: "var_1 ... var_n", note: "One column per template variable, in the same order as {{1}}, {{2}} or your named variables." });
  guide.addRow({ column: "media_url", note: "Public HTTPS image, video or PDF link when the template has a media header. Leave blank to use the template default." });
  guide.addRow({ column: "opt_in", note: "yes / no. Rows without consent are excluded automatically." });
  guide.addRow({ column: "external_id", note: "Optional CRM id, kept in the error report for reconciliation." });
  const buffer = await workbook.xlsx.writeBuffer();
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="ap-flow-sample.xlsx"',
    },
  });
}
