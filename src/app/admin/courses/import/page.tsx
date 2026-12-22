import type { Metadata } from "next";
import { getOwnerScope } from "@/lib/auth/scope";
import { PageHeader } from "../../_components/page-header";
import { CourseImporter } from "./course-importer";

export const metadata: Metadata = { title: "Kurslarni import qilish — Admin" };

export default async function CourseImportPage() {
  await getOwnerScope();
  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <PageHeader
        crumbs={[{ label: "Kurslar", href: "/admin/courses" }, { label: "ZIP import" }]}
        title="Kurslarni import qilish"
        subtitle="Bitta ZIP'da bir necha kurs yoki kursning bir qismi bo'lishi mumkin. Avval ko'rik chiqadi, tasdiqlaguningizcha hech narsa yozilmaydi."
      />
      <CourseImporter />
    </div>
  );
}
