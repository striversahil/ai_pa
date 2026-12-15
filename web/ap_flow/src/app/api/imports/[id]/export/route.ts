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
  const rows = await q<{ row_number: number; phone: string | null; status: string; error: string | null; raw: Record<string, string> }>(
    "SELECT row_number, phone, status, error, raw FROM import_rows WHERE import_id = $1 AND status <> 'VALID' ORDER BY row_number",
    [id]
  );
  const csv = toCsv(
    ["row", "phone", "status", "error", "original_data"],
    rows.rows.map((row) => [row.row_number, row.phone || "", row.status, row.error || "", JSON.stringify(row.raw)])
  );
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="import-errors-' + id.slice(0, 8) + '.csv"',
    },
  });
}
