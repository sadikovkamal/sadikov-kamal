import "server-only";

import { db } from "@/db";
import { auditLog } from "@/db/schema";

/** Append an audit_log row; pass the transaction so it commits with the change. */
export async function audit(
  tx: Pick<typeof db, "insert">,
  entry: {
    actorId: string | null;
    action: string;
    targetType: string;
    targetId?: string | null;
    details?: Record<string, unknown>;
  }
): Promise<void> {
  await tx.insert(auditLog).values({ ...entry, details: entry.details ?? {} });
}
