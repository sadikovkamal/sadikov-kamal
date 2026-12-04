import type { Metadata } from "next";
import { getOwnerScope } from "@/lib/auth/scope";
import { listSourcesWithCounts } from "@/lib/taxonomy/queries";
import { SourcesExplorer } from "./sources-explorer";
import { PageHeader } from "../_components/page-header";

export const metadata: Metadata = {
  title: "Manbalar — Admin",
  description: "Olimpiadalar, kitoblar va kurslar manbalar ro'yxati.",
};

export default async function SourcesPage() {
  const { ownerId } = await getOwnerScope();
  const sources = await listSourcesWithCounts(ownerId);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Taksonomiya"
        title="Manbalar"
        subtitle="Olimpiadalar, kitoblar va kurslar."
      />
      <SourcesExplorer sources={sources} />
    </div>
  );
}
