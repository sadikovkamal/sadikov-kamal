import type { Metadata } from "next";
import { getOwnerScope } from "@/lib/auth/scope";
import { listSourcesWithCounts } from "@/lib/taxonomy/queries";
import { SourcesExplorer } from "./sources-explorer";

export const metadata: Metadata = {
  title: "Manbalar — Admin",
  description: "Olimpiadalar, kitoblar va kurslar manbalar ro'yxati.",
};

export default async function SourcesPage() {
  const { ownerId, user, readOnly } = await getOwnerScope();
  const sources = await listSourcesWithCounts(ownerId);

  // Header lives in the (client) explorer: its title and crumbs follow
  // the `?parent=<code>` folder the user is in.
  return <SourcesExplorer sources={sources} canManage={user.isAdmin && !readOnly} />;
}
