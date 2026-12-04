"use client";

import { useEffect, useRef, useState } from "react";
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

const STATUS: Record<SubmissionRow["status"], string> = {
  submitted: "Tekshirilmoqda",
  graded: "Baholandi",
  returned: "Qaytarildi — qayta yuboring",
};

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

  const pick = "flex-1 cursor-pointer rounded-lg bg-secondary px-3 py-3 text-center text-sm";
  return (
    <section className="space-y-3 rounded-xl bg-card p-3">
      {submissions.map((s) => (
        <div key={s.id} className="space-y-2 border-b pb-3 text-sm last:border-b-0">
          <p className="font-medium">
            {s.attemptNo}-urinish · {STATUS[s.status]}
            {s.status === "graded" && ` · ${s.score ?? 0}${maxPoints !== null ? ` / ${maxPoints}` : ""} ball`}
          </p>
          {s.comment && <p className="text-muted-foreground">O&apos;qituvchi: {s.comment}</p>}
          <div className="flex flex-wrap gap-2">
            {s.images?.map((i) => <SubmissionImage key={i.id} id={i.id} />)}
          </div>
        </div>
      ))}

      <AttemptsLine attempts={attempts} />
      {attempts.canSubmit && (
        <div className="space-y-2">
          <div className="flex gap-2">
            <label className={pick}>
              Kamera
              <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={onPick} disabled={busy} />
            </label>
            <label className={pick}>
              Galereya
              <input type="file" accept="image/*" multiple className="sr-only" onChange={onPick} disabled={busy} />
            </label>
          </div>
          {files.length > 0 && (
            <ul className="space-y-1 text-sm">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2">
                  <span className="truncate">{f.name || `Rasm ${i + 1}`}</span>
                  <button
                    type="button"
                    onClick={() => setFiles((xs) => xs.filter((_, j) => j !== i))}
                    className="text-destructive"
                    disabled={busy}
                  >
                    Olib tashlash
                  </button>
                </li>
              ))}
            </ul>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
          <PrimaryAction
            label={`Yechimni yuborish (${files.length}/${MAX_FILES})`}
            onClick={() => void onSend()}
            disabled={files.length === 0}
            busy={busy}
          />
        </div>
      )}

      {solutions && solutions.length > 0 && (
        <div className="space-y-2 border-t pt-3">
          <p className="text-sm font-medium">Yechim</p>
          {solutions.map((s, i) => (
            <TgMarkdown key={i} source={s} className="text-sm" />
          ))}
        </div>
      )}
    </section>
  );
}
