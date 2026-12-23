import { notFound } from "next/navigation";
import { getOwnerScope } from "@/lib/auth/scope";
import { getCourse } from "@/lib/courses/queries";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "../../_components/page-header";
import { CourseTabs, CourseTitle, StatusActions, StatusBadge } from "../course-ui";

export default async function CourseLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { ownerId } = await getOwnerScope();
  const { id } = await params;
  const course = /^[0-9a-f-]{36}$/i.test(id) ? await getCourse(ownerId, id) : null;
  if (!course) notFound();

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <div className="flex flex-col gap-4 border-b border-line pb-4">
        <PageHeader
          crumbs={[{ label: "Kurslar", href: "/admin/courses" }, { label: course.title }]}
          title={<CourseTitle key={course.title} courseId={course.id} title={course.title} />}
          meta={
            <>
              <StatusBadge status={course.status} />
              {course.externalId && <span className="chip mono h-5 px-1.5 text-[11px]">{course.externalId}</span>}
              <span className="mono text-[12px] text-ink3">o&apos;zgargan {formatDate(course.updatedAt)}</span>
            </>
          }
          actions={<StatusActions courseId={course.id} status={course.status} />}
        />
        <CourseTabs courseId={course.id} />
      </div>
      {children}
    </div>
  );
}
