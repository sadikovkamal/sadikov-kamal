"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { IMAGE_ACCEPT } from "@/lib/storage/image-mime";
import Image from "next/image";
import { ImagePlus, Layers, Trash2, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SlugField } from "@/components/slug-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  buildSourceTree,
  flattenSourceTree,
} from "@/lib/taxonomy/source-codes";
import { uploadImageAction } from "@/app/admin/_actions/upload-image";
import {
  createSourceAction,
  updateSourceAction,
  deleteSourceAction,
} from "./_actions";
import { SourceLogo } from "./source-logo";
import { toast } from "@/components/toast";
import { actionErrorMessage } from "@/components/action-error";

export interface SourceShape {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  logoStorageKey: string | null;
  logoPublicUrl: string | null;
  description: string | null;
  slug?: string | null;
}

const NO_PARENT = "__none__";

export function SourceEditDialog({
  mode,
  source,
  allSources,
  defaultParentId,
  onClose,
  onRequestDelete,
}: {
  mode: "create" | "edit";
  source?: SourceShape;
  allSources: SourceShape[];
  /** When opening "Yangi manba" inside a parent view, pre-fill the
   *  parent picker with that parent's id. Ignored in edit mode. */
  defaultParentId?: string | null;
  onClose: () => void;
  /** Admins: open the full delete dialog (lift / branch) instead of the inline confirm. */
  onRequestDelete?: () => void;
}) {
  const [name, setName] = useState(source?.name ?? "");
  const [parentId, setParentId] = useState<string>(
    source?.parentId ?? defaultParentId ?? NO_PARENT
  );
  const [logoStorageKey, setLogoStorageKey] = useState<string | null>(
    source?.logoStorageKey ?? null
  );
  const [logoPublicUrl, setLogoPublicUrl] = useState<string | null>(
    source?.logoPublicUrl ?? null
  );
  const [description, setDescription] = useState(source?.description ?? "");
  const [slug, setSlug] = useState(source?.slug ?? "");
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isPending, startTransition] = useTransition();

  const flat = useMemo(
    () => flattenSourceTree(buildSourceTree(allSources)),
    [allSources]
  );

  const blockedIds = useMemo(() => {
    if (!source) return new Set<string>();
    const childrenByParent = new Map<string, string[]>();
    for (const s of allSources) {
      if (s.parentId) {
        const arr = childrenByParent.get(s.parentId) ?? [];
        arr.push(s.id);
        childrenByParent.set(s.parentId, arr);
      }
    }
    const blocked = new Set<string>([source.id]);
    const queue = [source.id];
    while (queue.length) {
      const next = queue.shift()!;
      for (const childId of childrenByParent.get(next) ?? []) {
        if (!blocked.has(childId)) {
          blocked.add(childId);
          queue.push(childId);
        }
      }
    }
    return blocked;
  }, [allSources, source]);

  const parentOptions = flat.filter((n) => !blockedIds.has(n.source.id));
  const selectedParent = parentOptions.find((n) => n.source.id === parentId);

  function onSave(e?: React.FormEvent) {
    e?.preventDefault();
    if (isPending || name.trim().length === 0) return;
    setError(null);
    const payload = {
      name: name.trim(),
      parentId: parentId === NO_PARENT ? null : parentId,
      logoStorageKey,
      description: description.trim() || null,
      slug: slug.trim(),
    };
    startTransition(async () => {
      try {
        const res =
          mode === "create"
            ? await createSourceAction(payload)
            : await updateSourceAction(source!.id, payload);
        if ("error" in res) setError(res.error);
        else {
          toast("Manba saqlandi");
          onClose();
        }
      } catch (e) {
        setError(actionErrorMessage(e));
      }
    });
  }

  function onDelete() {
    if (!source) return;
    setError(null);
    startTransition(async () => {
      try {
        const res = await deleteSourceAction(source.id);
        if ("error" in res) setError(res.error);
        else {
          toast("Manba o'chirildi");
          onClose();
        }
      } catch (e) {
        setError(actionErrorMessage(e));
      }
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !isPending && onClose()}>
      <DialogContent className="sm:max-w-md" showCloseButton={!isPending}>
        <form onSubmit={onSave} className="contents" aria-busy={isPending}>
          <DialogHeader>
            <DialogTitle>{mode === "create" ? "Yangi manba" : "Manbani tahrirlash"}</DialogTitle>
            {mode === "edit" && source && (
              <p className="mono text-[12px] text-ink3">{source.code}</p>
            )}
          </DialogHeader>
          <fieldset disabled={isPending} className="flex min-w-0 flex-col gap-3.5 disabled:opacity-60">
            <div className="lbl">
              <label htmlFor="source-name">Nomi</label>
              <Input
                id="source-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Masalan: IMO 2025"
                autoFocus={mode === "create"}
                className="h-11 sm:h-9"
              />
            </div>

            <div className="lbl">
              <label htmlFor="source-parent">Ota manba</label>
              <Select value={parentId} onValueChange={(v) => setParentId(v ?? NO_PARENT)}>
                <SelectTrigger id="source-parent" className="h-11! w-full text-base sm:h-9! md:text-[13.5px]">
                  <SelectValue placeholder="Tanlang">
                    {(value) => {
                      if (!value || value === NO_PARENT) {
                        return (
                          <span className="flex items-center gap-2 text-ink2">
                            <Layers className="size-3.5 text-ink3" aria-hidden />
                            Asosiy manba
                          </span>
                        );
                      }
                      return selectedParent?.source.name ?? "Tanlang";
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent className="max-h-[320px]">
                  <SelectItem value={NO_PARENT} className="min-h-10 sm:min-h-0">
                    <span className="flex items-center gap-2 text-ink2">
                      <Layers className="size-3.5 shrink-0" aria-hidden />
                      <span>Asosiy manba</span>
                    </span>
                  </SelectItem>
                  {parentOptions.map(({ source: s, depth }) => (
                    <SelectItem key={s.id} value={s.id} className="min-h-10 sm:min-h-0">
                      <ParentRow name={s.name} depth={depth} />
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Logo — optional. Uploaded immediately on file pick; the
                form just stores the resulting storage_key. */}
            <div className="lbl">
              <span>
                Logo <span className="font-normal text-ink3">· ixtiyoriy</span>
              </span>
              <LogoPicker
                name={name || source?.name || "?"}
                currentKey={logoStorageKey}
                currentUrl={logoPublicUrl}
                uploadPrefix={`sources/${source?.id ?? "draft"}`}
                onChange={(key, url) => {
                  setLogoStorageKey(key);
                  setLogoPublicUrl(url);
                }}
              />
            </div>

            {/* Description — free-form admin notes. Shown in the info
                modal on /admin/sources and the source page header. */}
            <SlugField id="source-slug" value={slug} onChange={setSlug} placeholder="Masalan: M3781" />
            <div className="lbl">
              <label htmlFor="source-description">
                Ma&apos;lumot <span className="font-normal text-ink3">· ixtiyoriy</span>
              </label>
              <Textarea
                id="source-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                placeholder="Manba haqida qo'shimcha izoh, havola, eslatma…"
              />
            </div>

            {error && (
              <p role="alert" className="rounded-lg border border-err/30 bg-err-soft px-3 py-2 text-[13px] text-err">
                {error}
              </p>
            )}
          </fieldset>
          <DialogFooter>
            {mode === "edit" &&
              (confirmDelete ? (
                <span className="flex items-center gap-2 sm:mr-auto">
                  <button
                    type="button"
                    className="btn dd max-sm:h-11 max-sm:flex-1"
                    onClick={onDelete}
                    disabled={isPending}
                  >
                    Ha, o&apos;chirish
                  </button>
                  <button
                    type="button"
                    className="btn g max-sm:h-11"
                    onClick={() => setConfirmDelete(false)}
                    disabled={isPending}
                  >
                    Yo&apos;q
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className="btn d sm:mr-auto"
                  onClick={() => (onRequestDelete ? onRequestDelete() : setConfirmDelete(true))}
                  disabled={isPending}
                >
                  <Trash2 aria-hidden />
                  O&apos;chirish
                </button>
              ))}
            <button type="button" className="btn" onClick={onClose} disabled={isPending}>
              Bekor qilish
            </button>
            <button
              type="submit"
              className="btn p min-w-28"
              disabled={isPending || name.trim().length === 0}
            >
              {isPending && <span className="spin border-white/35 border-t-white" aria-hidden />}
              {isPending ? "Saqlanmoqda" : mode === "create" ? "Yaratish" : "Saqlash"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// --- Logo picker -------------------------------------------------------------

function LogoPicker({
  name,
  currentKey,
  currentUrl,
  uploadPrefix,
  onChange,
}: {
  name: string;
  currentKey: string | null;
  currentUrl: string | null;
  uploadPrefix: string;
  onChange: (storageKey: string | null, publicUrl: string | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File) {
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("prefix", uploadPrefix);
      const res = await uploadImageAction(fd);
      if ("success" in res && res.success) {
        onChange(res.storageKey, res.publicUrl);
      } else {
        setError(res.error ?? "Yuklab bo'lmadi");
      }
    } catch (e) {
      setError(actionErrorMessage(e, "Yuklab bo'lmadi"));
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2.5">
        {currentUrl ? (
          <div className="relative size-12 shrink-0 overflow-hidden rounded-lg border border-line bg-s2">
            <Image src={currentUrl} alt="Logo ko'rinishi" fill sizes="48px" className="object-contain p-1" />
          </div>
        ) : (
          <SourceLogo name={name} publicUrl={null} size="md" className="size-12" />
        )}

        <input
          ref={inputRef}
          type="file"
          accept={IMAGE_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFile(f);
          }}
        />

        <button
          type="button"
          className="btn sm max-sm:h-11"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
        >
          {uploading ? <span className="spin" aria-hidden /> : <ImagePlus aria-hidden />}
          {uploading ? "Yuklanmoqda" : currentKey ? "Almashtirish" : "Logo yuklash"}
        </button>

        {currentKey && (
          <button
            type="button"
            className="btn sm g max-sm:h-11"
            onClick={() => onChange(null, null)}
            disabled={uploading}
          >
            <X aria-hidden />
            Olib tashlash
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-[12px] font-normal text-err">
          {error}
        </p>
      )}
    </div>
  );
}

function ParentRow({ name, depth }: { name: string; depth: number }) {
  return (
    <span
      className="flex items-center gap-1.5 min-w-0"
      style={{ paddingLeft: `${depth * 14}px` }}
    >
      {depth > 0 && (
        <span className="shrink-0 text-ink3" aria-hidden>
          ↳
        </span>
      )}
      <span className="truncate">{name}</span>
    </span>
  );
}

