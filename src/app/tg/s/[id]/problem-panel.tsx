"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CircleAlert, ImagePlus, RotateCw, X } from "lucide-react";
import { StatusChip, type Tone } from "@/components/grafit";
import { formatDue } from "@/lib/courses/due";
import { cn } from "@/lib/utils";
import { PrimaryAction, useTelegram } from "../../telegram-provider";
import { ImageViewer } from "@/components/image-viewer";
import { postErrorText, publicError, type PostResult } from "../../tg-load";
import { TgMarkdown } from "../../tg-markdown";
import { clearPhotoDraft, loadPhotoDraft, savePhotoDraft } from "../../draft-store";
import {
  AttemptsLine,
  invalidateProgress,
  useReportDraft,
  type Attempts,
  type Draft,
  type SubmissionRow,
} from "./test-panel";

const MAX_FILES = 5;
// Handwriting on an A4 page stays legible at 2000 px; the quality ladder
// below still lands under the cap (the server accepts up to 2 MB).
const MAX_SIDE = 2000;
const MAX_BYTES = 1.5 * 1024 * 1024;
const UPLOAD_TIMEOUT_MS = 90_000;

/** Downscale to a long side ≤ MAX_SIDE and re-encode as JPEG ≤ 1.5 MB. */
async function compress(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    let blob: Blob | null = null;
    for (const quality of [0.85, 0.7, 0.55, 0.4]) {
      blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
      if (blob && blob.size <= MAX_BYTES) break;
    }
    // Free the pixel buffer now: five phone photos would otherwise pile up.
    canvas.width = canvas.height = 0;
    if (!blob || blob.size > MAX_BYTES) throw new Error("encode failed");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * multipart POST with upload progress (fetch can't report it) and a
 * timeout. Never rejects: failures come back as user-facing text.
 */
function upload(
  url: string,
  form: FormData,
  initData: string,
  onProgress: (percent: number) => void
): Promise<PostResult> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("Authorization", `tma ${initData}`);
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.min(99, Math.round((100 * e.loaded) / e.total)));
    };
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // not JSON: fall back to the generic text
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve({ ok: true, data: body });
      resolve({ ok: false, status: xhr.status, error: postErrorText(xhr.status, publicError(body)) });
    };
    xhr.ontimeout = () =>
      resolve({ ok: false, error: "Yuklash juda uzoq davom etdi. Aloqani tekshirib, qayta urinib ko'ring." });
    xhr.onerror = () =>
      resolve({ ok: false, error: navigator.onLine ? "Yuborib bo'lmadi. Qayta urinib ko'ring." : "Internet aloqasi yo'q" });
    xhr.send(form);
  });
}

/** A private submission photo: fetched with initData, shown as a blob URL (tap to zoom/rotate). */
export function SubmissionImage({
  id,
  alt = "Yuborilgan yechim",
  thumbClass = "size-20",
}: {
  id: string;
  alt?: string;
  thumbClass?: string;
}) {
  const { tgFetch } = useTelegram();
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let url: string | null = null;
    let live = true;
    tgFetch(`/api/files/submissions/${id}`)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (!live) return;
        if (b) setSrc((url = URL.createObjectURL(b)));
        else setFailed(true);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, tgFetch, attempt]);
  if (failed && !src) {
    return (
      <button
        type="button"
        onClick={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
        aria-label="Rasm yuklanmadi. Qayta urinish"
        className={`flex shrink-0 flex-col items-center justify-center gap-1 rounded-[10px] border border-line bg-s2 p-1 text-center text-[11px] text-ink3 ${thumbClass}`}
      >
        <RotateCw className="size-4" aria-hidden />
        Qayta
      </button>
    );
  }
  return <ImageViewer src={src} alt={alt} thumbClass={thumbClass} />;
}

const STATUS: Record<SubmissionRow["status"], { tone: Tone; text: string }> = {
  submitted: { tone: "warn", text: "Tekshirilmoqda" },
  graded: { tone: "ok", text: "Baholandi" },
  returned: { tone: "err", text: "Qaytarildi — qayta yuboring" },
};

interface Picked {
  key: number;
  /** Identity of the source file, to skip the same photo picked twice. */
  sig: string;
  status: "processing" | "ready" | "error";
  blob?: Blob;
  url?: string;
}

/** 6.3: send 1–5 photos of the solution; history with teacher's grade. */
export function ProblemPanel({
  stepId,
  maxPoints,
  attempts,
  submissions,
  solutions,
  answerMd = null,
  onDone,
  onDraft,
}: {
  stepId: string;
  maxPoints: number | null;
  attempts: Attempts;
  submissions: SubmissionRow[];
  solutions: string[] | null;
  answerMd?: string | null;
  onDone: () => void;
  onDraft: (d: Draft) => void;
}) {
  const { initData, haptic } = useTelegram();
  const [picked, setPicked] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  // MainButton's handler can fire twice before `busy` re-renders: guard synchronously.
  const inFlight = useRef(false);
  const nextKey = useRef(0);
  // Every preview URL made here, so unmount can release what's left.
  const urls = useRef(new Set<string>());
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    const all = urls.current;
    return () => {
      live.current = false;
      all.forEach((u) => URL.revokeObjectURL(u));
      all.clear();
    };
  }, []);
  const release = useCallback((items: Picked[]) => {
    for (const p of items) {
      if (!p.url) continue;
      URL.revokeObjectURL(p.url);
      urls.current.delete(p.url);
    }
  }, []);

  // Restore photos picked before the app was closed or reloaded.
  const restored = useRef(false);
  useEffect(() => {
    if (!attempts.canSubmit) return;
    void loadPhotoDraft(stepId).then((photos) => {
      if (!live.current || photos.length === 0) return;
      const items = photos.slice(0, MAX_FILES).map((p): Picked => {
        const url = URL.createObjectURL(p.blob);
        urls.current.add(url);
        return { key: nextKey.current++, sig: p.sig, status: "ready", blob: p.blob, url };
      });
      setPicked((xs) => {
        const have = new Set(xs.map((x) => x.sig));
        const add = items.filter((i) => !have.has(i.sig)).slice(0, MAX_FILES - xs.length);
        release(items.filter((i) => !add.includes(i)));
        return [...add, ...xs];
      });
    }).finally(() => {
      restored.current = true;
    });
  }, [attempts.canSubmit, stepId, release]);

  const processing = picked.some((p) => p.status === "processing");
  const ready = picked.filter((p) => p.status === "ready");
  // Keep the draft in step with the ready photos (after the restore, so
  // an empty first render can't wipe what is being restored).
  const readySigs = ready.map((p) => p.sig).join("|");
  useEffect(() => {
    if (!restored.current || !attempts.canSubmit) return;
    void savePhotoDraft(
      stepId,
      picked.filter((p) => p.status === "ready").map((p) => ({ sig: p.sig, blob: p.blob! }))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the ready set
  }, [readySigs, attempts.canSubmit, stepId]);
  useReportDraft(busy ? "busy" : picked.length > 0 ? "dirty" : "none", onDraft);

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    setSent(false);
    const have = new Set(picked.map((p) => p.sig));
    const fresh: { item: Picked; file: File }[] = [];
    let skipped = 0;
    for (const file of files) {
      const sig = `${file.name}:${file.size}:${file.lastModified}`;
      if (have.has(sig)) {
        skipped++;
        continue;
      }
      if (picked.length + fresh.length >= MAX_FILES) break;
      have.add(sig);
      fresh.push({ item: { key: nextKey.current++, sig, status: "processing" }, file });
    }
    const overflow = picked.length + files.length - skipped > MAX_FILES;
    setError(
      overflow
        ? `Ko'pi bilan ${MAX_FILES} ta rasm yuborish mumkin.`
        : skipped > 0
          ? "Bu rasm allaqachon tanlangan."
          : null
    );
    if (fresh.length === 0) return;
    setPicked((xs) => [...xs, ...fresh.map((f) => f.item)]);
    // Compress right away, one at a time (memory): a bad file is marked
    // here, on its own tile, instead of failing the whole batch at send.
    void (async () => {
      for (const { item, file } of fresh) {
        let done: Partial<Picked>;
        try {
          const blob = await compress(file);
          const url = URL.createObjectURL(blob);
          if (!live.current) return URL.revokeObjectURL(url);
          urls.current.add(url);
          done = { status: "ready", blob, url };
        } catch {
          done = { status: "error" };
        }
        if (!live.current) return;
        setPicked((xs) => {
          if (xs.some((p) => p.key === item.key)) return xs.map((p) => (p.key === item.key ? { ...p, ...done } : p));
          // Removed while it was being prepared.
          if (done.url) {
            URL.revokeObjectURL(done.url);
            urls.current.delete(done.url);
          }
          return xs;
        });
      }
    })();
  }

  function remove(key: number) {
    release(picked.filter((p) => p.key === key));
    setPicked((xs) => xs.filter((p) => p.key !== key));
    setError(null);
  }

  async function onSend() {
    if (inFlight.current || ready.length === 0 || processing) return;
    inFlight.current = true;
    setBusy(true);
    setPercent(0);
    setError(null);
    const form = new FormData();
    for (const p of ready) form.append("images", p.blob!, "photo.jpg");
    const res = await upload(`/api/tg/student/steps/${stepId}/submit`, form, initData, setPercent);
    inFlight.current = false;
    // Sent even if the student left the step meanwhile: the draft must go,
    // or the same photos would come back on the next visit.
    if (res.ok) {
      void clearPhotoDraft(stepId);
      invalidateProgress();
    }
    if (!live.current) return;
    setBusy(false);
    if (res.ok) {
      haptic("success");
      release(picked);
      setPicked([]);
      setSent(true);
      return onDone();
    }
    haptic("error");
    setError(res.error);
    // 409: the attempt state moved on (deadline passed, or an earlier try
    // did arrive although its response was lost) — show what the server has.
    if (res.status === 409) onDone();
  }

  const pick = cn(
    "flex aspect-[3/4] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-line2 bg-s1 text-[13px] font-medium text-ink2 transition-colors hover:border-ink3 hover:text-ink",
    "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-acc-ink",
    "has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 [&_svg]:size-5"
  );
  const full = picked.length >= MAX_FILES;
  return (
    <section className="rise d2 flex flex-col gap-3" aria-label="Yechim yuborish">
      {submissions.length > 0 && (
        <ul className="card overflow-hidden">
          {submissions.map((s) => (
            <li key={s.id} className="flex flex-col gap-2 border-b border-line px-3.5 py-3 text-[13px] last:border-b-0">
              <div className="flex items-center justify-between gap-2">
                <span className="subtle">
                  <span className="mono">{s.attemptNo}</span>-urinish
                  {s.createdAt && (
                    <>
                      {" · "}
                      <span className="mono">{formatDue(s.createdAt)}</span>
                    </>
                  )}
                </span>
                <StatusChip tone={STATUS[s.status].tone}>
                  {s.status === "graded" ? (
                    <span className="mono">
                      {s.score ?? 0}
                      {maxPoints !== null ? ` / ${maxPoints}` : ""} ball
                    </span>
                  ) : (
                    STATUS[s.status].text
                  )}
                </StatusChip>
              </div>
              {s.comment && (
                <p className="muted">
                  <span className="text-ink">O&apos;qituvchi:</span> {s.comment}
                </p>
              )}
              {s.images && s.images.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {s.images.map((img, i) => (
                    <SubmissionImage
                      key={img.id}
                      id={img.id}
                      alt={`${s.attemptNo}-urinish, rasm ${i + 1}/${s.images!.length}`}
                      thumbClass="size-16"
                    />
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {sent && (
        <p role="status" className="rise flex items-center gap-2.5 rounded-[10px] bg-ok-soft px-3 py-2.5 text-[13px] text-ok">
          Yechim yuborildi. O&apos;qituvchi tekshirgach, bahosi shu yerda ko&apos;rinadi.
        </p>
      )}

      {attempts.canSubmit && (
        <div className="flex flex-col gap-2.5">
          <p className="text-[13px] font-medium text-ink">
            Yechim rasmlari{" "}
            <span className="subtle mono font-normal">
              · {picked.length} / {MAX_FILES}
            </span>
          </p>
          <ul className="grid grid-cols-3 gap-2" aria-label="Tanlangan rasmlar">
            {picked.map((p, i) => (
              <li
                key={p.key}
                className="popin relative aspect-[3/4] overflow-hidden rounded-[10px] border border-line bg-s2"
              >
                {p.status === "ready" ? (
                  <ImageViewer
                    src={p.url!}
                    alt={`Tanlangan rasm ${i + 1}/${picked.length}`}
                    thumbClass="size-full rounded-none border-0"
                  />
                ) : p.status === "processing" ? (
                  <span className="skel block size-full rounded-none" role="status" aria-label={`Rasm ${i + 1} tayyorlanmoqda`} />
                ) : (
                  <span
                    role="alert"
                    className="flex size-full items-center justify-center bg-err-soft p-1 text-center text-[12px] text-err"
                  >
                    O&apos;qib bo&apos;lmadi
                  </span>
                )}
                {!busy && (
                  <button
                    type="button"
                    onClick={() => remove(p.key)}
                    aria-label={`${i + 1}-rasmni olib tashlash`}
                    className="absolute top-0 right-0 flex size-11 items-center justify-center"
                  >
                    <span className="flex size-7 items-center justify-center rounded-full border border-line2 bg-s1 text-ink">
                      <X className="size-3.5" aria-hidden />
                    </span>
                  </button>
                )}
              </li>
            ))}
            {!full && (
              <>
                <li>
                  <label className={pick}>
                    <Camera aria-hidden />
                    Kamera
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="sr-only"
                      onChange={onPick}
                      disabled={busy}
                    />
                  </label>
                </li>
                <li>
                  <label className={pick}>
                    <ImagePlus aria-hidden />
                    Galereya
                    <input type="file" accept="image/*" multiple className="sr-only" onChange={onPick} disabled={busy} />
                  </label>
                </li>
              </>
            )}
          </ul>
          {picked.some((p) => p.status === "error") && (
            <p className="text-[13px] text-err">
              Belgilangan rasmni o&apos;qib bo&apos;lmadi — uni olib tashlab, boshqasini tanlang (JPEG yoki PNG).
            </p>
          )}
          {busy && (
            <div role="status" className="flex flex-col gap-1.5 text-[13px] text-ink2">
              <p>
                Yuborilmoqda: <span className="mono">{ready.length}</span> ta rasm ·{" "}
                <span className="mono">{percent}%</span>
              </p>
              <span className="block h-1.5 overflow-hidden rounded-full bg-s3">
                <span className="block h-full bg-acc transition-[width]" style={{ width: `${percent}%` }} />
              </span>
            </div>
          )}
          {error && (
            <p role="alert" className="shake flex items-center gap-2 text-[13px] text-err">
              <CircleAlert className="size-4 shrink-0" aria-hidden />
              {error}
            </p>
          )}
          <PrimaryAction
            label={processing ? "Rasmlar tayyorlanmoqda…" : `Yechimni yuborish (${ready.length}/${MAX_FILES})`}
            onClick={() => void onSend()}
            disabled={ready.length === 0 || processing}
            busy={busy}
          />
        </div>
      )}
      <AttemptsLine attempts={attempts} />

      {answerMd && (
        <div className="card flex flex-col gap-2 px-3.5 py-3">
          <p className="cap">Javob</p>
          <TgMarkdown source={answerMd} className="read [&>:first-child]:mt-0 [&>:last-child]:mb-0" />
        </div>
      )}
      {solutions && solutions.length > 0 && (
        <div className="card flex flex-col gap-2 px-3.5 py-3">
          <p className="cap">Yechim</p>
          {solutions.map((s, i) => (
            <TgMarkdown key={i} source={s} className="read [&>:first-child]:mt-0" />
          ))}
        </div>
      )}
    </section>
  );
}
