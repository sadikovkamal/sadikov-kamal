"use client";

import { CoursesList } from "../courses-list";
import { useBack } from "../use-back";

export default function CoursesPage() {
  useBack("/tg");
  return <CoursesList />;
}
