import type { Metadata } from "next";
import { getOwnerScope } from "@/lib/auth/scope";
import { listAgeCategoriesWithCounts } from "@/lib/taxonomy/queries";
import { AgeCategoriesList } from "./age-categories-list";
import { PageHeader } from "../_components/page-header";

export const metadata: Metadata = {
  title: "Yosh toifasi — Admin",
  description: "Masalalarni auditoriya bo'yicha guruhlash.",
};

export default async function AgeCategoriesPage() {
  const { ownerId } = await getOwnerScope();
  const categories = await listAgeCategoriesWithCounts(ownerId);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Taksonomiya"
        title="Yosh toifasi"
        subtitle="Masalalarni audiotoriya bo'yicha guruhlash."
      />
      <AgeCategoriesList categories={categories} />
    </div>
  );
}
