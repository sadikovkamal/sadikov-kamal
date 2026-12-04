import type { Metadata } from "next";
import { getOwnerScope } from "@/lib/auth/scope";
import { listTopicsWithCounts } from "@/lib/taxonomy/queries";
import { TopicsTree } from "./topics-tree";
import { PageHeader } from "../_components/page-header";

export const metadata: Metadata = {
  title: "Mavzular — Admin",
  description: "Masalalarning mavzu ierarxiyasi.",
};

export default async function TopicsPage() {
  const { ownerId } = await getOwnerScope();
  const topics = await listTopicsWithCounts(ownerId);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Taksonomiya"
        title="Mavzular"
        subtitle="Ierarxik tasnif."
      />
      <TopicsTree topics={topics} />
    </div>
  );
}
