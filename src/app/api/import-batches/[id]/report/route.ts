import { NextResponse } from "next/server";
import { getOwnerScope } from "@/lib/auth/scope";
import { getBatch, reportCsv } from "@/lib/imports/batches";
import { tashkentDayKey } from "@/lib/utils";

export const dynamic = "force-dynamic";

/**
 * CSV report of one import run: qator, external_id, kod, holat, xato.
 * Owner-scoped: another teacher's batch id is a 404.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { ownerId } = await getOwnerScope();
  const batch = await getBatch(id, ownerId);
  if (!batch) return NextResponse.json({ error: "Topilmadi" }, { status: 404 });
  const stamp = tashkentDayKey(batch.createdAt);
  return new Response(reportCsv(batch.report), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="import-${batch.kind}-${stamp}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
