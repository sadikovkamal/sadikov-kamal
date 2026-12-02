"use client";

import { useEffect, useState } from "react";
import { useTelegram } from "../../telegram-provider";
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

/** A private submission photo: fetched with initData, shown as a blob URL. */
function SubmissionImage({ id }: { id: string }) {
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
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- blob URL, not optimisable
    <img src={src} alt="Yuborilgan yechim" className="size-20 rounded-lg object-cover" />
  ) : (
    <span className="block size-20 rounded-lg bg-muted" aria-hidden />
  );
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

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    setError(picked.length + files.length > MAX_FILES ? `Ko'pi bilan ${MAX_FILES} ta rasm` : null);
    setFiles((xs) => [...xs, ...picked].slice(0, MAX_FILES));
  }

  async function onSend() {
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
          <button
            type="button"
            onClick={onSend}
            disabled={busy || files.length === 0}
            className="w-full rounded-lg bg-primary px-4 py-3 text-primary-foreground disabled:opacity-40"
          >
            {busy ? "Yuborilmoqda…" : `Yechimni yuborish (${files.length}/${MAX_FILES})`}
          </button>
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
