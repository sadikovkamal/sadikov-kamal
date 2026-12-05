import type { Metadata } from "next";
import { getOwnerScope } from "@/lib/auth/scope";
import { listMethodsWithCounts } from "@/lib/taxonomy/queries";
import { MethodsTree } from "./methods-tree";

export const metadata: Metadata = {
  title: "Metodlar — Admin",
  description: "Masalalarni yechish metodlari ierarxiyasi.",
};

export default async function MethodsPage() {
  const { ownerId } = await getOwnerScope();
  const methods = await listMethodsWithCounts(ownerId);

  return <MethodsTree methods={methods} />;
}
