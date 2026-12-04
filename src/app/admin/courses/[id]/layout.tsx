import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { getCourse } from "@/lib/courses/queries";
import { CourseTabs, StatusActions, StatusBadge } from "../course-ui";

export default async function CourseLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { ownerId, readOnly } = await getOwnerScope();
  const { id } = await params;
  const course = /^[0-9a-f-]{36}$/i.test(id) ? await getCourse(ownerId, id) : null;
  if (!course) notFound();

  return (
    <div className="space-y-5">
      <header className="space-y-3">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs text-muted-foreground">
          <Link href="/admin/courses" className="hover:text-foreground transition-colors">
            Kurslar
          </Link>
          <ChevronRight className="size-3" aria-hidden />
          <span className="truncate text-foreground/80">{course.title}</span>
        </nav>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="font-display text-[34px] leading-[1.05] tracking-tight sm:text-[38px] truncate">{course.title}</h1>
            <StatusBadge status={course.status} />
          </div>
          {!readOnly && <StatusActions courseId={course.id} status={course.status} />}
        </div>
        <CourseTabs courseId={course.id} />
      </header>
      {children}
    </div>
  );
}
