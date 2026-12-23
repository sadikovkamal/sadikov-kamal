"use client";

import { memo, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { ArrowDown, ArrowUp, ArrowUpRight, Check, Code, Eye, EyeOff, Pencil, Trash2, WandSparkles } from "lucide-react";
import { MarkdownPreview } from "@/components/markdown-preview";
import { toVisual } from "@/components/rich-editor/markdown";
import { MenuRow } from "@/components/rich-editor/slash-menu";
import { VideoEmbed } from "@/components/video-embed";
import type { DocLevel, DocStep } from "@/lib/courses/doc";
import { formatDue, fromDueInput, toDueInput } from "@/lib/courses/due";
import { parseYouTubeId } from "@/lib/courses/youtube";
import { resolveImageRefs } from "@/lib/storage/image-ref";
import { cn } from "@/lib/utils";
import { BLOCKS, insertBlock, videoFrom } from "./block-items";
import { AddButton, Gutter, Handle, useEnv } from "./controls";
import { TestPanel } from "./panels";
import { leave, useDoc, useStore } from "./store";
import "@/components/rich-editor/rich-editor.css";

export const loadEditor = () => import("@/components/rich-editor");
const RichEditor = dynamic(() => loadEditor().then((m) => m.RichEditor), { ssr: false });
const SourceEditor = dynamic(() => import("@/components/markdown-editor").then((m) => m.MarkdownEditor), { ssr: false });

const PLACEHOLDER = "Yozing yoki «/» bosing";

/** Move and delete: the end of every block's menu. */
export function MoveRows({ level, id, close, onDelete }: { level: DocLevel; id: string; close: () => void; onDelete: () => void }) {
  const store = useStore();
  const row = (by: -1 | 1) => (
    <MenuRow
      item={{ id: `${by}`, label: by === -1 ? "Yuqoriga" : "Pastga", icon: by === -1 ? ArrowUp : ArrowDown, words: "" }}
      disabled={!store.shiftTarget(level, id, by)}
      className="disabled:opacity-40"
      onClick={() => {
        store.shift(level, id, by);
        close();
      }}
    />
  );
  return (
    <>
      {row(-1)}
      {row(1)}
      <MenuRow
        item={{ id: "delete", label: "O'chirish", icon: Trash2, words: "" }}
        onClick={() => {
          close();
          onDelete();
        }}
      />
    </>
  );
}

const NAME = { text: "Matn", video: "Video", problem: "Masala", test: "Test" } as const;

/** One step of a point. */
export const StepBlock = memo(function StepBlock({ step, pointId }: { step: DocStep; pointId: string }) {
  const store = useStore();
  const { confirm } = useEnv();
  const inSource = useDoc((s) => s.source.has(step.id));
  const [editingTest, setEditingTest] = useState(false);

  async function remove() {
    if (step.kind !== "text" || step.bodyMd.trim()) {
      const ok = await confirm({
        title: `${NAME[step.kind]} o'chirilsinmi?`,
        description:
          step.bank !== null
            ? `${step.bank.code} bankda qoladi. O'quvchilar javob bergan bo'lsa, qadam faqat yashiriladi.`
            : undefined,
      });
      if (!ok) return;
    }
    store.remove("step", step.id);
  }

  return (
    <div
      data-node={step.id}
      data-level="step"
      className={cn("group/row relative", step.kind === "text" ? "py-[5px] max-md:pr-8" : "py-2", step.hidden && "opacity-55")}
    >
      {!step.draft && (
        <Gutter className={step.kind === "text" ? "top-1.5 max-md:-top-0.5" : "top-3.5"}>
          <span className="max-md:hidden">
            <AddButton pointId={pointId} after={step.id} label="Pastiga blok qo'shish" />
          </span>
          <Handle level="step" id={step.id} name={NAME[step.kind]}>
            {(close) => (
              <>
                {step.kind === "text" && (
                  <MenuRow
                    item={
                      inSource
                        ? { id: "visual", label: "Oddiy ko'rinishda tahrirlash", icon: WandSparkles, words: "" }
                        : { id: "source", label: "Markdown kodini tahrirlash", icon: Code, words: "" }
                    }
                    onClick={() => {
                      close();
                      store.setSource(step.id, !inSource);
                    }}
                  />
                )}
                {step.kind === "test" && (
                  <MenuRow
                    item={{ id: "edit", label: "Testni tahrirlash", icon: Pencil, words: "" }}
                    onClick={() => {
                      close();
                      setEditingTest(true);
                    }}
                  />
                )}
                <MenuRow
                  item={{
                    id: "hide",
                    label: step.hidden ? "O'quvchilarga ko'rsatish" : "O'quvchilardan yashirish",
                    icon: step.hidden ? Eye : EyeOff,
                    words: "",
                  }}
                  onClick={() => {
                    close();
                    store.apply({ type: "hide", id: step.id, hidden: !step.hidden });
                  }}
                />
                <MoveRows level="step" id={step.id} close={close} onDelete={remove} />
              </>
            )}
          </Handle>
        </Gutter>
      )}
      {step.hidden && (
        <p className="mb-1 flex items-center gap-1.5 text-[12px] text-ink3">
          <EyeOff className="size-3.5" aria-hidden />
          O&apos;quvchilarga ko&apos;rinmaydi
        </p>
      )}
      {step.kind === "text" && <TextBlock step={step} pointId={pointId} inSource={inSource} />}
      {step.kind === "video" && <VideoBlock step={step} />}
      {step.bank &&
        (editingTest ? (
          <TestPanel
            edit={step.bank}
            onClose={() => setEditingTest(false)}
            onSaved={(item) => {
              store.bankChanged(item);
              setEditingTest(false);
            }}
          />
        ) : (
          <BankBlock step={step} onEdit={step.kind === "test" ? () => setEditingTest(true) : null} />
        ))}
    </div>
  );
});

function TextBlock({ step, pointId, inSource }: { step: DocStep; pointId: string; inSource: boolean }) {
  const store = useStore();
  const { r2Base, courseId } = useEnv();
  const { id } = step;
  const caret = useDoc((s) => (s.editing?.id === id ? s.editing.caret : null));
  const prefix = `courses/${courseId}`;

  if (caret === null) {
    return (
      <div
        data-stop={id}
        role="textbox"
        aria-multiline
        aria-label="Matn"
        tabIndex={0}
        className="cursor-text outline-none"
        onClick={(e) => {
          e.preventDefault();
          if (window.getSelection()?.isCollapsed !== false) store.edit(id, { x: e.clientX, y: e.clientY });
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.target !== e.currentTarget) return;
          e.preventDefault();
          store.edit(id, "start");
        }}
      >
        {step.bodyMd.trim() ? (
          <MarkdownPreview source={resolveImageRefs(step.bodyMd, r2Base)} className="lesson" />
        ) : (
          <p className="text-[16px] leading-[27px] text-ink3 opacity-60">Bo&apos;sh matn</p>
        )}
      </div>
    );
  }
  return (
    <div data-stop={id}>
      <TextEditor
        value={step.bodyMd}
        source={inSource}
        caret={caret}
        prefix={prefix}
        r2Base={r2Base}
        onChange={(md) => store.setText(id, md)}
        onBlock={(block, before, rest) => {
          const at = store.split(id, before, rest);
          insertBlock(store, block, pointId, at.after);
        }}
        onPasteLine={(text, before, rest) => {
          const url = videoFrom(text);
          if (!url) return false;
          const at = store.split(id, before, rest);
          store.addText(pointId, store.addVideo(pointId, at.after, url));
          return true;
        }}
        onLeave={(dir) => leave(store, id, dir)}
        onEmptyBackspace={() => {
          leave(store, id, -1);
          store.remove("step", id);
        }}
      />
    </div>
  );
}

type EditorProps = React.ComponentProps<typeof RichEditor>;

/** Markdown the visual editor can't hold whole (tables, code…) is edited as code. */
function TextEditor({
  value,
  source,
  prefix,
  ...rest
}: Omit<EditorProps, "blocks" | "placeholder" | "uploadPrefix"> & { source: boolean; prefix: string }) {
  const [opened] = useState(value);
  const visual = useMemo(() => !source && toVisual(opened) !== null, [source, opened]);
  if (visual) return <RichEditor {...rest} value={value} uploadPrefix={prefix} blocks={BLOCKS} placeholder={PLACEHOLDER} />;
  return (
    <div className="overflow-hidden rounded-[10px] border border-line2 text-[14px]">
      <SourceEditor value={value} onChange={rest.onChange} uploadPrefix={prefix} minHeight="120px" />
    </div>
  );
}

function VideoBlock({ step }: { step: DocStep }) {
  const store = useStore();
  const [draft, setDraft] = useState<string | null>(null);
  const video = parseYouTubeId(step.videoUrl ?? "");
  const url = draft === null ? null : videoFrom(draft.trim());
  return (
    <div className="flex flex-col gap-1.5 max-md:pr-8">
      {video && <VideoEmbed id={video} />}
      {draft === null ? (
        <button
          type="button"
          onClick={() => setDraft(step.videoUrl ?? "")}
          className="mono self-start truncate rounded-[5px] text-left text-[12px] text-ink3 hover:text-ink"
        >
          {step.videoUrl}
        </button>
      ) : (
        <input
          autoFocus
          aria-label="YouTube havolasi"
          aria-invalid={url === null}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            const next = videoFrom(e.target.value.trim());
            if (next && next !== step.videoUrl) store.apply({ type: "step", id: step.id, videoUrl: next });
          }}
          onBlur={() => setDraft(null)}
          onKeyDown={(e) => e.key === "Enter" && setDraft(null)}
          className="inp mono max-w-[520px] max-md:h-11! max-md:text-base"
        />
      )}
    </div>
  );
}

/** A bank problem or test: shown as students see it, with its points and deadline at hand. */
function BankBlock({ step, onEdit }: { step: DocStep; onEdit: (() => void) | null }) {
  const store = useStore();
  const { r2Base } = useEnv();
  const bank = step.bank!;
  const md = (s: string) => resolveImageRefs(s, r2Base);
  return (
    <article className="overflow-hidden rounded-[12px] border border-line bg-s1">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-1.5 pr-1.5 pl-3 text-[12.5px] text-ink2 max-md:pr-9">
        <span className="font-medium text-ink">{NAME[step.kind]}</span>
        <a
          href={`/admin/${bank.kind === "problem" ? "problems" : "tests"}/${bank.code}`}
          target="_blank"
          rel="noreferrer"
          title="Bankda ochish"
          className="mono flex items-center gap-0.5 text-ink3 hover:text-acc-ink"
        >
          {bank.code}
          <ArrowUpRight className="size-3" aria-hidden />
        </a>
        <span className="flex-1" />
        <Due dueAt={step.dueAt} onChange={(dueAt) => store.apply({ type: "step", id: step.id, dueAt })} />
        <Points value={step.maxPoints ?? 0} onChange={(maxPoints) => store.apply({ type: "step", id: step.id, maxPoints }, 500)} />
        {onEdit && (
          <button type="button" className="btn g ic sm max-md:hidden!" aria-label="Testni tahrirlash" title="Tahrirlash" onClick={onEdit}>
            <Pencil aria-hidden />
          </button>
        )}
      </header>
      <div className="flex flex-col gap-3 px-3 py-3 sm:px-4">
        <MarkdownPreview source={md(bank.bodyMd)} className="lesson" />
        {bank.test?.kind === "closed" && (
          <ul className="flex flex-col gap-1">
            {bank.test.options.map((o, i) => (
              <li key={o.id} className={cn("flex items-baseline gap-2.5 text-[14.5px]", o.isCorrect ? "text-ink" : "text-ink2")}>
                <span
                  className={cn(
                    "mono flex size-5 shrink-0 translate-y-0.5 items-center justify-center self-start rounded-[5px] text-[11px] [&_svg]:size-3",
                    o.isCorrect ? "bg-ok-soft text-ok" : "bg-s3 text-ink3"
                  )}
                >
                  {o.isCorrect ? <Check strokeWidth={3} aria-label="To'g'ri" /> : String.fromCharCode(65 + i)}
                </span>
                <MarkdownPreview source={md(o.bodyMd)} className="min-w-0 text-[14.5px] text-inherit [&_p]:my-0" />
              </li>
            ))}
          </ul>
        )}
        {bank.test?.kind === "open" && (
          <p className="flex flex-wrap items-center gap-1.5 text-[13px] text-ink3">
            Javob:
            {bank.test.answers.map((a, i) => (
              <span key={i} className="mono rounded-[5px] bg-ok-soft px-1.5 py-0.5 text-[12.5px] text-ok">
                {a.text}
                {a.tolerance ? ` ± ${a.tolerance}` : ""}
              </span>
            ))}
          </p>
        )}
      </div>
    </article>
  );
}

function Points({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <label className="flex items-center gap-1 text-ink3">
      <input
        aria-label="Maksimal ball"
        inputMode="numeric"
        value={text ?? value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const t = e.target.value.replace(/\D/g, "").slice(0, 4);
          setText(t);
          if (t !== "" && Number(t) <= 1000 && Number(t) !== value) onChange(Number(t));
        }}
        onBlur={() => setText(null)}
        className="tnum h-7 w-9 rounded-[6px] border border-line2 bg-bg text-center text-[12.5px] text-ink outline-none focus:border-acc max-md:h-9 max-md:w-11 max-md:text-base"
      />
      ball
    </label>
  );
}

export function Due({ dueAt, onChange }: { dueAt: string | null; onChange: (iso: string | null) => void }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Muddat (Toshkent vaqti)"
        className={cn("rounded-[5px] px-1 py-1 hover:text-ink max-md:py-2", dueAt ? "tnum text-ink2" : "text-ink3")}
      >
        {dueAt ? `${formatDue(dueAt)} gacha` : "Muddatsiz"}
      </button>
    );
  }
  return (
    <input
      autoFocus
      type="datetime-local"
      aria-label="Muddat (Toshkent vaqti)"
      defaultValue={toDueInput(dueAt)}
      onChange={(e) => {
        const d = fromDueInput(e.target.value);
        if (d !== undefined && (e.target.value || e.target.validity.valid)) onChange(d?.toISOString() ?? null);
      }}
      onBlur={() => setOpen(false)}
      onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && setOpen(false)}
      className="mono h-7 rounded-[6px] border border-line2 bg-bg px-1.5 text-[12px] text-ink outline-none focus:border-acc max-md:h-9 max-md:text-base"
    />
  );
}
