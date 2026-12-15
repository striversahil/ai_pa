import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { toCsv } from "@/lib/api";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const { id } = await params;
  const rows = await q<{
    row_number: number;
    phone: string;
    status: string;
    wamid: string | null;
    error_code: string | null;
    error_message: string | null;
    updated_at: string;
  }>("SELECT row_number, phone, status, wamid, error_code, error_message, updated_at FROM campaign_recipients WHERE campaign_id = $1 ORDER BY row_number", [id]);
  const csv = toCsv(
    ["row", "phone", "status", "wamid", "error_code", "error_message", "updated_at"],
    rows.rows.map((row) => [row.row_number, row.phone, row.status, row.wamid || "", row.error_code || "", row.error_message || "", row.updated_at])
  );
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="campaign-' + id.slice(0, 8) + '-report.csv"',
    },
  });
}
