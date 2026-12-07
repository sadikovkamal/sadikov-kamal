import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getOwnerScope } from "@/lib/auth/scope";
import { getCourse } from "@/lib/courses/queries";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Kurs sozlamalari — Admin" };

export default async function CourseSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { ownerId, readOnly } = await getOwnerScope();
  const course = await getCourse(ownerId, (await params).id);
  if (!course) notFound();
  return (
    <SettingsForm
      readOnly={readOnly}
      initial={{
        courseId: course.id,
        title: course.title,
        descriptionMd: course.descriptionMd,
        sequentialUnlock: course.sequentialUnlock,
        solutionVisibility: course.solutionVisibility,
        completionRule: course.completionRule,
        maxAttempts: course.maxAttempts === null ? "" : String(course.maxAttempts),
      }}
    />
  );
}
