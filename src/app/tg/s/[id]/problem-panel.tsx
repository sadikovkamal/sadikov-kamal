"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CircleAlert, ImagePlus, X } from "lucide-react";
import { StatusChip, type Tone } from "@/components/grafit";
import { cn } from "@/lib/utils";
import { PrimaryAction, useTelegram } from "../../telegram-provider";
import { ImageViewer } from "@/components/image-viewer";
import { TgMarkdown } from "../../tg-markdown";
import { AttemptsLine, useStudentPost, type Attempts, type SubmissionRow } from "./test-panel";

const MAX_FILES = 5;
const MAX_SIDE = 1600;
const MAX_BYTES = 1.5 * 1024 * 1024;

/** Downscale to a long side ≤ 1600 px and re-encode as JPEG ≤ 1.5 MB. */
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
    if (!blob) throw new Error("encode failed");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A private submission photo: fetched with initData, shown as a blob URL (tap to zoom/rotate). */
export function SubmissionImage({ id, thumbClass = "size-20" }: { id: string; thumbClass?: string }) {
  const { tgFetch } = useTelegram();
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let live = true;
    tgFetch(`/api/files/submissions/${id}`)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (b && live) setSrc((url = URL.createObjectURL(b)));
      })
      .catch(() => {});
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, tgFetch]);
  return <ImageViewer src={src} alt="Yuborilgan yechim" thumbClass={thumbClass} />;
}

const STATUS: Record<SubmissionRow["status"], { tone: Tone; text: string }> = {
  submitted: { tone: "warn", text: "Tekshirilmoqda" },
  graded: { tone: "ok", text: "Baholandi" },
  returned: { tone: "err", text: "Qaytarildi — qayta yuboring" },
};

/** Local preview of a picked photo (object URL revoked with the element). */
function PickedThumb({ file, index, onRemove, disabled }: { file: File; index: number; onRemove: () => void; disabled: boolean }) {
  const attach = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return;
      const url = URL.createObjectURL(file);
      img.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [file]
  );
  return (
    <li className="popin relative aspect-[3/4] overflow-hidden rounded-[10px] border border-line bg-s2">
      {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
      <img ref={attach} alt={`Rasm ${index + 1}`} className="size-full object-cover" />
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        aria-label={`${index + 1}-rasmni olib tashlash`}
        className="absolute top-0 right-0 flex size-11 items-center justify-center disabled:opacity-50"
      >
        <span className="flex size-7 items-center justify-center rounded-full border border-line2 bg-s1 text-ink">
          <X className="size-3.5" aria-hidden />
        </span>
      </button>
    </li>
  );
}

/** 6.3: send 1–5 photos of the solution; history with teacher's grade. */
export function ProblemPanel({
  stepId,
  maxPoints,
  attempts,
  submissions,
  solutions,
  onDone,
}: {
  stepId: string;
  maxPoints: number | null;
  attempts: Attempts;
  submissions: SubmissionRow[];
  solutions: string[] | null;
  onDone: () => void;
}) {
  const post = useStudentPost();
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // MainButton's handler can fire twice before `busy` re-renders: guard synchronously.
  const inFlight = useRef(false);

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    setError(picked.length + files.length > MAX_FILES ? `Ko'pi bilan ${MAX_FILES} ta rasm` : null);
    setFiles((xs) => [...xs, ...picked].slice(0, MAX_FILES));
  }

  async function onSend() {
    if (inFlight.current || files.length === 0) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      for (const f of files) form.append("images", await compress(f), "photo.jpg");
      const err = await post(`/api/tg/student/steps/${stepId}/submit`, form);
      if (err) setError(err);
      else {
        setFiles([]);
        onDone();
      }
    } catch {
      setError("Rasmni o'qib bo'lmadi. Boshqa rasm tanlang.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const pick = cn(
    "flex aspect-[3/4] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-line2 bg-s1 text-[13px] font-medium text-ink2 transition-colors hover:border-ink3 hover:text-ink",
    "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-acc-ink",
    "has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 [&_svg]:size-5"
  );
  return (
    <section className="rise d2 flex flex-col gap-3" aria-label="Yechim yuborish">
      {submissions.length > 0 && (
        <ul className="card overflow-hidden">
          {submissions.map((s) => (
            <li key={s.id} className="flex flex-col gap-2 border-b border-line px-3.5 py-3 text-[13px] last:border-b-0">
              <div className="flex items-center justify-between gap-2">
                <span className="subtle">
                  <span className="mono">{s.attemptNo}</span>-urinish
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
                  {s.images.map((i) => (
                    <SubmissionImage key={i.id} id={i.id} thumbClass="size-16" />
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {attempts.canSubmit && (
        <div className="flex flex-col gap-2.5">
          <p className="text-[13px] font-medium text-ink">
            Yechim rasmlari{" "}
            <span className="subtle mono font-normal">
              · {files.length} / {MAX_FILES}
            </span>
          </p>
          <ul className="grid grid-cols-3 gap-2" aria-label="Tanlangan rasmlar">
            {files.map((f, i) => (
              <PickedThumb
                key={`${f.name}-${f.size}-${i}`}
                file={f}
                index={i}
                disabled={busy}
                onRemove={() => setFiles((xs) => xs.filter((_, j) => j !== i))}
              />
            ))}
            {files.length < MAX_FILES && (
              <>
                <li>
                  <label className={pick}>
                    <Camera aria-hidden />
                    Kamera
                    <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={onPick} disabled={busy} />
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
          {error && (
            <p role="alert" className="shake flex items-center gap-2 text-[13px] text-err">
              <CircleAlert className="size-4 shrink-0" aria-hidden />
              {error}
            </p>
          )}
          <PrimaryAction
            label={`Yechimni yuborish (${files.length}/${MAX_FILES})`}
            onClick={() => void onSend()}
            disabled={files.length === 0}
            busy={busy}
          />
        </div>
      )}
      <AttemptsLine attempts={attempts} />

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
