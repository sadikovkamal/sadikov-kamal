import type { Metadata } from "next";
import { getOwnerScope } from "@/lib/auth/scope";
import { PageHeader } from "../../_components/page-header";
import { TestForm } from "../test-form";
import { loadTestTaxonomy } from "../_taxonomy";

export const metadata: Metadata = { title: "Yangi test — Admin" };

export default async function NewTestPage() {
  const { ownerId, readOnly } = await getOwnerScope();
  const { topicsAvailable, ageCategoriesAvailable } = await loadTestTaxonomy(ownerId);

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <PageHeader
        crumbs={[{ label: "Testlar", href: "/admin/tests" }, { label: "Yangi test" }]}
        title="Yangi test"
        subtitle="Yopiq (variantli) yoki ochiq (javob yoziladi) savol."
      />
      <div className="rise d1">
        <TestForm
          readOnly={readOnly}
          defaultValues={{
            kind: "closed",
            bodyMd: "",
            explanationMd: "",
            topicIds: [],
            ageCategoryIds: [],
            options: [],
            answers: [],
          }}
          topicsAvailable={topicsAvailable}
          ageCategoriesAvailable={ageCategoriesAvailable}
        />
      </div>
    </div>
  );
}
