import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getOwnerScope } from "@/lib/auth/scope";
import { getCourse, listCourseChoices } from "@/lib/courses/queries";
import { courseLink } from "@/lib/sales/links";
import { SalesForm } from "./sales-form";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Kurs sozlamalari — Admin" };

export default async function CourseSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { ownerId } = await getOwnerScope();
  const course = await getCourse(ownerId, (await params).id);
  if (!course) notFound();
  const choices = await listCourseChoices(ownerId);
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <SalesForm
        courseId={course.id}
        published={course.status === "published"}
        initial={{
          priceUzs: course.priceUzs === null ? "" : String(course.priceUzs),
          priceStars: course.priceStars === null ? "" : String(course.priceStars),
        }}
        link={courseLink(course.id)}
      />
    <SettingsForm
      programs={choices.programs}
      courses={choices.courses.filter((c) => c.externalId !== course.externalId)}
      initial={{
        courseId: course.id,
        title: course.title,
        descriptionMd: course.descriptionMd,
        programId: course.programId ?? "",
        outcome: course.outcome ?? "",
        requires: course.requires,
        sequentialUnlock: course.sequentialUnlock,
        // Tests are graded at once: the two "after" settings mean the same.
        solutionVisibility:
          course.solutionVisibility === "after_graded" ? "after_submit" : course.solutionVisibility,
        completionRule: course.completionRule,
        maxAttempts: course.maxAttempts === null ? "" : String(course.maxAttempts),
      }}
    />
    </div>
  );
}
