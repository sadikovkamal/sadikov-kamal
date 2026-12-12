import type { Metadata } from "next";
import { getOwnerScope } from "@/lib/auth/scope";
import { listAgeCategoriesWithCounts } from "@/lib/taxonomy/queries";
import { AgeCategoriesList } from "./age-categories-list";

export const metadata: Metadata = {
  title: "Yosh toifasi — Admin",
  description: "Masalalarni auditoriya bo'yicha guruhlash.",
};

export default async function AgeCategoriesPage() {
  const { ownerId, user, readOnly } = await getOwnerScope();
  const categories = await listAgeCategoriesWithCounts(ownerId);

  return <AgeCategoriesList categories={categories} canManage={user.isAdmin && !readOnly} />;
}
