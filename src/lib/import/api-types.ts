// Request / response shapes of POST /api/admin/import (problems ZIP
// import). Type-only: safe to import from client components.
import type { ValidationReport } from "./validate";
import type { ImportMode } from "@/lib/imports/batches";

export type { ImportMode };

export type UploadUrlResult =
  | {
      success: true;
      uploadUrl: string;
      storageKey: string;
      /** Echoed back so the client sends the matching PUT Content-Type. */
      contentType: string;
    }
  | { error: string };

export interface PreviewSuccess {
  success: true;
  size: number;
  /** SHA-256 of the ZIP: the import refuses a different file. */
  bundleSha: string;
  /** First problem (0-based) this slice validated. */
  from: number;
  /** Where the next slice starts; null after the last one. */
  next: number | null;
  validation: ValidationReport;
  parsedSummary: {
    problemCount: number;
    imageCount: number;
  };
}
export type PreviewResult = PreviewSuccess | { error: string };

export type StartResult = { success: true; batchId: string; total: number } | { error: string };

export interface ChunkProgress {
  processed: number;
  total: number;
  done: boolean;
  created: number;
  updated: number;
  skipped: number;
}
export type ChunkResult = ({ success: true } & ChunkProgress) | { error: string };
export type ResumeResult = ({ success: true } & ChunkProgress) | { error: string };

export interface RunSummary extends ChunkProgress {
  createdCodes: string[];
  updatedCodes: string[];
  errors: string[];
}
export type FinishResult = ({ success: true; batchId: string } & RunSummary) | { error: string };

/** Body of POST /api/admin/import. */
export type ImportRequest =
  | { op: "upload-url" }
  | { op: "preview"; storageKey: string; from: number }
  | { op: "start"; storageKey: string; mode: ImportMode; filename?: string; bundleSha: string }
  | { op: "chunk"; batchId: string; from: number }
  | { op: "stop"; batchId: string; reason: string }
  | { op: "resume"; batchId: string }
  | { op: "finish"; batchId: string };
