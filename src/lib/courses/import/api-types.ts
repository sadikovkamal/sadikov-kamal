// Request / response shapes of POST /api/admin/course-import. Type-only:
// safe to import from client components.
import type { ChunkResult, ImportMode, ResumeResult, RunSummary, StartResult, UploadUrlResult } from "@/lib/import/api-types";

export type { ChunkResult, ImportMode, ResumeResult, StartResult, UploadUrlResult };

/** One file of the ZIP in the preview. */
export interface UnitView {
  path: string;
  kind: "programs" | "course" | "chapter";
  id: string | null;
  title: string;
  status: "ok" | "error";
  action: "create" | "update";
  /** An "update" that would write nothing. */
  unchanged: boolean;
  /** "12-qator: …" */
  errors: string[];
  warnings: string[];
  /** Chapters only. */
  stages: number;
  steps: number;
  /** Stored steps the import would hide / delete. */
  hide: number;
  remove: number;
}

export interface CoursePreviewSuccess {
  success: true;
  bundleSha: string;
  /** Files in the ZIP; the slice covered [from, next ?? total). */
  total: number;
  from: number;
  next: number | null;
  units: UnitView[];
  bundleErrors: string[];
  bundleWarnings: string[];
  /** `ref=` values the bank doesn't have. */
  missingRefs: string[];
}
export type CoursePreviewResult = CoursePreviewSuccess | { error: string };

export type CourseFinishResult =
  | ({ success: true; batchId: string } & Omit<RunSummary, "createdCodes" | "updatedCodes">)
  | { error: string };

export type CourseImportRequest =
  | { op: "upload-url" }
  | { op: "preview"; storageKey: string; from: number }
  | { op: "start"; storageKey: string; mode: ImportMode; filename?: string; bundleSha: string }
  | { op: "chunk"; batchId: string; from: number }
  | { op: "stop"; batchId: string; reason: string }
  | { op: "resume"; batchId: string }
  | { op: "finish"; batchId: string };
