"use client";

/**
 * Per-step drafts that survive closing or reloading the Mini App (a lost
 * connection or Telegram killing the webview must not cost the student
 * the photos they picked or the answer they typed). Best effort: storage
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

// ---- photos (IndexedDB: blobs are too big for localStorage) ---------------

const DB_NAME = "tg-drafts";
const STORE = "photos";

export interface PhotoDraft {
  sig: string;
  blob: Blob;
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => {
        db.close();
        resolve(req.result ?? null);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function loadPhotoDraft(stepId: string): Promise<PhotoDraft[]> {
  const rec = await withStore<{ at: number; photos: PhotoDraft[] } | undefined>("readonly", (s) =>
    s.get(stepId)
  );
  if (!rec || !Array.isArray(rec.photos)) return [];
  if (Date.now() - rec.at > MAX_AGE_MS) {
    void clearPhotoDraft(stepId);
    return [];
  }
  return rec.photos.filter((p) => p && typeof p.sig === "string" && p.blob instanceof Blob);
}

export async function savePhotoDraft(stepId: string, photos: PhotoDraft[]): Promise<void> {
  if (photos.length === 0) return clearPhotoDraft(stepId);
  await withStore("readwrite", (s) => s.put({ at: Date.now(), photos }, stepId));
}

export async function clearPhotoDraft(stepId: string): Promise<void> {
  await withStore("readwrite", (s) => s.delete(stepId));
}
