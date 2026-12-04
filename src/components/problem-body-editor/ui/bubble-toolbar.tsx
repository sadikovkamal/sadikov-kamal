"use client";

/**
 * Floating format bar shown over a text selection: turn-into, bold, italic,
 * strike, code, link and "make formula". Mirrors the Notion selection menu.
 */

import { useState } from "react";
import { BubbleMenu } from "@tiptap/react/menus";
import { useEditorState, type Editor } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import { Bold, ChevronDown, Code, Italic, Link2, Strikethrough, Unlink } from "lucide-react";
import { cn } from "@/lib/utils";
import { blockKeysStorage } from "../schema/block-keys";
import { TURN_INTO, currentBlockId } from "./commands";

export function BubbleToolbar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      link: e.isActive("link"),
      href: (e.getAttributes("link").href as string | undefined) ?? "",
      block: currentBlockId(e),
      linkRequest: blockKeysStorage(e).linkRequest,
    }),
  });
  const [turnOpen, setTurnOpen] = useState(false);
  const [linkDraft, setLinkDraft] = useState<string | null>(null);
  const [seenLinkRequest, setSeenLinkRequest] = useState(0);

  // Mod+K from the keyboard opens the link field (derived during render).
  if (state.linkRequest !== seenLinkRequest) {
    setSeenLinkRequest(state.linkRequest);
    setLinkDraft(state.href);
  }

  const current = TURN_INTO.find((c) => c.id === state.block) ?? TURN_INTO[0]!;

  const applyLink = () => {
    const href = (linkDraft ?? "").trim();
    const chain = editor.chain().focus().extendMarkRange("link");
    if (href) chain.setLink({ href: /^[a-z]+:|^\//i.test(href) ? href : `https://${href}` }).run();
    else chain.unsetLink().run();
    setLinkDraft(null);
  };

  const toFormula = () => {
    const { from, to } = editor.state.selection;
    const text = editor.state.doc.textBetween(from, to, " ");
    editor
      .chain()
      .focus()
      .insertContentAt({ from, to }, { type: "mathInline", attrs: { latex: text, justInserted: true } })
      .run();
  };

  return (
    <BubbleMenu
      editor={editor}
      options={{ placement: "top", offset: 8 }}
      shouldShow={({ editor: e, state: s, from, to }) => {
        if (!e.isEditable || from === to) return false;
        if (s.selection instanceof NodeSelection) return false;
        if (e.isActive("codeBlock")) return false;
        return s.doc.textBetween(from, to).trim().length > 0;
      }}
      className="z-[70]"
    >
      <div
        role="toolbar"
        aria-label="Matn formati"
        className="animate-fade flex items-center gap-0.5 rounded-xl bg-[#161b2e] p-1 text-[#eee9dd] shadow-[0_12px_30px_-12px_rgb(22_27_46/0.6)]"
        onMouseDown={(e) => {
          // Keep the selection while clicking buttons (not the link input).
          if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
        }}
      >
        {linkDraft !== null ? (
          <form
            className="flex items-center gap-1 px-1"
            onSubmit={(e) => {
              e.preventDefault();
              applyLink();
            }}
          >
            <input
              autoFocus
              aria-label="Havola manzili"
              placeholder="https://…"
              value={linkDraft}
              onChange={(e) => setLinkDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setLinkDraft(null);
                  editor.commands.focus();
                }
              }}
              className="h-7 w-56 rounded-md bg-white/10 px-2 text-sm text-white placeholder:text-white/50 outline-none focus:ring-2 focus:ring-[#d9ae5b]"
            />
            <button type="submit" className="h-7 rounded-md px-2 text-sm font-medium text-[#d9ae5b] hover:bg-white/10">
              Saqlash
            </button>
          </form>
        ) : (
          <>
            <div className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={turnOpen}
                onClick={() => setTurnOpen((o) => !o)}
                className="flex h-7 items-center gap-1 rounded-md px-2 text-[13px] hover:bg-white/10"
              >
                {current.label}
                <ChevronDown className="size-3.5 opacity-70" aria-hidden />
              </button>
              {turnOpen && (
                <div
                  role="menu"
                  aria-label="Turini o'zgartirish"
                  className="absolute top-full left-0 mt-2 w-52 rounded-xl bg-popover p-1 text-popover-foreground shadow-[0_20px_40px_-16px_rgb(22_27_46/0.4)] ring-1 ring-foreground/10"
                >
                  <p className="px-2 pt-1.5 pb-1 font-mono text-[10.5px] tracking-[0.12em] text-muted-foreground uppercase">
                    Turini o&apos;zgartirish
                  </p>
                  {TURN_INTO.map((cmd) => (
                    <button
                      key={cmd.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={cmd.id === state.block}
                      onClick={() => {
                        cmd.run(editor);
                        setTurnOpen(false);
                      }}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted",
                        cmd.id === state.block && "bg-accent-brand-soft"
                      )}
                    >
                      <span className="w-6 text-center font-display italic text-muted-foreground">{cmd.glyph}</span>
                      {cmd.label}
                      {cmd.id === state.block && <span className="ml-auto text-accent-brand">✓</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <Sep />
            <Btn label="Qalin (⌘B)" active={state.bold} onClick={() => editor.chain().focus().toggleBold().run()}>
              <Bold className="size-4" />
            </Btn>
            <Btn label="Kursiv (⌘I)" active={state.italic} onClick={() => editor.chain().focus().toggleItalic().run()}>
              <Italic className="size-4" />
            </Btn>
            <Btn label="Chizilgan" active={state.strike} onClick={() => editor.chain().focus().toggleStrike().run()}>
              <Strikethrough className="size-4" />
            </Btn>
            <Btn label="Kod (⌘E)" active={state.code} onClick={() => editor.chain().focus().toggleCode().run()}>
              <Code className="size-4" />
            </Btn>
            {state.link ? (
              <Btn label="Havolani olib tashlash" active onClick={() => editor.chain().focus().extendMarkRange("link").unsetLink().run()}>
                <Unlink className="size-4" />
              </Btn>
            ) : (
              <Btn label="Havola (⌘K)" onClick={() => setLinkDraft(state.href)}>
                <Link2 className="size-4" />
              </Btn>
            )}
            <Sep />
            <button
              type="button"
              onClick={toFormula}
              title="Belgilangan matnni formulaga aylantirish"
              className="h-7 rounded-md px-2 font-display text-[15px] italic text-[#d9ae5b] hover:bg-white/10"
            >
              √x Formula
            </button>
          </>
        )}
      </div>
    </BubbleMenu>
  );
}

function Sep() {
  return <span className="mx-0.5 h-4 w-px bg-white/15" aria-hidden />;
}

function Btn({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={label}
      onClick={onClick}
      className={cn(
        "flex size-7 items-center justify-center rounded-md hover:bg-white/10",
        active && "bg-white/15 text-white"
      )}
    >
      {children}
    </button>
  );
}
