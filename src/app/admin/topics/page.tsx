import type { Metadata } from "next";
import { getOwnerScope } from "@/lib/auth/scope";
import { listTopicsWithCounts } from "@/lib/taxonomy/queries";
import { TopicsTree } from "./topics-tree";

export const metadata: Metadata = {
  title: "Mavzular — Admin",
  description: "Masalalarning mavzu ierarxiyasi.",
};

export default async function TopicsPage() {
  const { ownerId, user, readOnly } = await getOwnerScope();
  const topics = await listTopicsWithCounts(ownerId);

  // Bulk / branch / delete-all: admins on their own bank (re-checked by
  // the server actions).
  return <TopicsTree topics={topics} canManage={user.isAdmin && !readOnly} />;
}
