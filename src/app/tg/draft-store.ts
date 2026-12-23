"use client";

/**
 * Per-step drafts that survive closing or reloading the Mini App (a lost
 * connection or Telegram killing the webview must not cost the student
 * the answer they typed). Best effort: storage
 * can be missing or full (private mode, old WebViews) — every call fails
 * quietly and the panel simply starts empty.
 */

const TEXT_PREFIX = "tg-draft:";
/** Drafts older than this are dropped on read. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface AnswerDraft {
  optionId: string | null;
  text: string;
}

export function loadAnswerDraft(stepId: string): AnswerDraft | null {
  try {
    const raw = localStorage.getItem(TEXT_PREFIX + stepId);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<AnswerDraft> & { at?: number };
    if (!d.at || Date.now() - d.at > MAX_AGE_MS) {
      localStorage.removeItem(TEXT_PREFIX + stepId);
      return null;
    }
    return {
      optionId: typeof d.optionId === "string" ? d.optionId : null,
      text: typeof d.text === "string" ? d.text : "",
    };
  } catch {
    return null;
  }
}

export function saveAnswerDraft(stepId: string, d: AnswerDraft): void {
  try {
    if (!d.optionId && !d.text.trim()) {
      localStorage.removeItem(TEXT_PREFIX + stepId);
      return;
    }
    localStorage.setItem(TEXT_PREFIX + stepId, JSON.stringify({ ...d, at: Date.now() }));
  } catch {
    /* storage unavailable or full */
  }
}

export function clearAnswerDraft(stepId: string): void {
  try {
    localStorage.removeItem(TEXT_PREFIX + stepId);
  } catch {
    /* ignore */
  }
}

