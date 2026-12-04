"use client";

import { useEffect, useRef, useState } from "react";
import { PrimaryAction, useTelegram } from "../../telegram-provider";
import { ImageViewer } from "@/components/image-viewer";
import { TgMarkdown } from "../../tg-markdown";
import { AttemptsLine, useStudentPost, type Attempts, type SubmissionRow } from "./test-panel";
import { Camera, ImagePlus, X } from "lucide-react";
import { Chip } from "../../tg-ui";

/** Local preview of a picked (not yet sent) photo. */
function FileThumb({ file, onRemove, disabled }: { file: File; onRemove: () => void; disabled: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const u = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return (
    <li className="animate-rise relative aspect-square overflow-hidden rounded-xl bg-muted ring-1 ring-border">
      {url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="size-full object-cover" />
      )}
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        aria-label="Rasmni olib tashlash"
        className="absolute right-1.5 top-1.5 inline-flex size-7 items-center justify-center rounded-full bg-[#161b2e]/80 text-white backdrop-blur-sm"
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </li>
  );
}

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

const STATUS: Record<SubmissionRow["status"], { label: string; tone: "warning" | "success" | "danger" }> = {
  submitted: { label: "Tekshirilmoqda", tone: "warning" },
  graded: { label: "Baholandi", tone: "success" },
  returned: { label: "Qaytarildi — qayta yuboring", tone: "danger" },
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

  const pick =
    "flex h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-input bg-card text-sm font-medium transition-transform active:scale-[0.98] has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/25 has-[:disabled]:opacity-50";
  return (
    <section className="space-y-4">
      {submissions.length > 0 && (
        <ul className="space-y-2.5">
          {submissions.map((s) => {
            const st = STATUS[s.status];
            return (
              <li key={s.id} className="surface-card space-y-2.5 p-3.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{s.attemptNo}-urinish</span>
                  <Chip tone={st.tone}>
                    {s.status === "graded"
                      ? `${s.score ?? 0}${maxPoints !== null ? ` / ${maxPoints}` : ""} ball`
                      : st.label}
                  </Chip>
                </div>
                {s.comment && (
                  <p className="rounded-lg bg-muted px-3 py-2 text-muted-foreground">
                    <span className="font-medium text-foreground">O&apos;qituvchi:</span> {s.comment}
                  </p>
                )}
                {s.images && s.images.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {s.images.map((i) => (
                      <SubmissionImage key={i.id} id={i.id} />
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <AttemptsLine attempts={attempts} />
      {attempts.canSubmit && (
        <div className="space-y-3">
          <p className="text-sm font-semibold">
            Yechim rasmlari <span className="font-normal text-muted-foreground">(1–{MAX_FILES})</span>
          </p>
          {files.length > 0 && (
            <ul className="grid grid-cols-3 gap-2">
              {files.map((f, i) => (
                <FileThumb
                  key={`${f.name}-${f.lastModified}-${i}`}
                  file={f}
                  disabled={busy}
                  onRemove={() => setFiles((xs) => xs.filter((_, j) => j !== i))}
                />
              ))}
            </ul>
          )}
          {files.length < MAX_FILES && (
            <div className="flex gap-2">
              <label className={pick}>
                <Camera className="size-4" aria-hidden />
                Kamera
                <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={onPick} disabled={busy} />
              </label>
              <label className={pick}>
                <ImagePlus className="size-4" aria-hidden />
                Galereya
                <input type="file" accept="image/*" multiple className="sr-only" onChange={onPick} disabled={busy} />
              </label>
            </div>
          )}
          {error && (
            <p role="alert" className="animate-shake rounded-xl bg-danger-soft px-3.5 py-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <PrimaryAction
            label={files.length ? `Yechimni yuborish (${files.length} ta rasm)` : "Avval rasm tanlang"}
            onClick={() => void onSend()}
            disabled={files.length === 0}
            busy={busy}
          />
        </div>
      )}

      {solutions && solutions.length > 0 && (
        <div className="space-y-2 rounded-2xl bg-gold-soft p-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-gold-strong">Yechim</p>
          {solutions.map((s, i) => (
            <TgMarkdown key={i} source={s} className="text-sm" />
          ))}
        </div>
      )}
    </section>
  );
}
