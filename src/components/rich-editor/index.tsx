"use client";

/**
 * The course editor's text surface: no frame and no toolbar, just the page.
 *
 * Marks and lists come from markdown habits ("# ", "- ", "**…**", "$x^2$"),
 * from the bubble over a selection, or from the "/" menu, which also offers
 * the blocks of the page around it (`blocks`). `value` is only read when the
 * editor opens; from then on it reports changes through `onChange`.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Extension, InputRule } from "@tiptap/core";
import { Blockquote } from "@tiptap/extension-blockquote";
import { Bold as BoldMark } from "@tiptap/extension-bold";
import { Code as CodeMark } from "@tiptap/extension-code";
import { Document } from "@tiptap/extension-document";
import { HardBreak } from "@tiptap/extension-hard-break";
import { Heading } from "@tiptap/extension-heading";
import { HorizontalRule } from "@tiptap/extension-horizontal-rule";
import { Italic as ItalicMark } from "@tiptap/extension-italic";
import { Link as LinkMark } from "@tiptap/extension-link";
import { BulletList, ListItem, ListKeymap, OrderedList } from "@tiptap/extension-list";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Strike } from "@tiptap/extension-strike";
import { Text } from "@tiptap/extension-text";
import { Dropcursor, Gapcursor, UndoRedo } from "@tiptap/extensions";
import { Node as PMNode, Slice } from "@tiptap/pm/model";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import { BubbleMenu, type BubbleMenuProps } from "@tiptap/react/menus";
import {
  Bold,
  Code,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Minus,
  Quote,
  Sigma,
  Strikethrough,
} from "lucide-react";
import { uploadImageAction } from "@/app/admin/_actions/upload-image";
import { actionErrorMessage } from "@/components/action-error";
import { ActiveMathfield } from "@/components/problem-body-editor/schema/extensions";
import { ImageNode } from "@/components/problem-body-editor/schema/image";
import { MathDisplay } from "@/components/problem-body-editor/schema/math-display";
import { MathInline } from "@/components/problem-body-editor/schema/math-inline";
import { FormulaToolbar } from "@/components/problem-body-editor/toolbar/formula-toolbar";
import { toast } from "@/components/toast";
import { IMAGE_ACCEPT } from "@/lib/storage/image-mime";
import { relativizeImageRefs, resolveImageRefs } from "@/lib/storage/image-ref";
import { imageSizeError } from "@/lib/storage/image-upload";
import { cn } from "@/lib/utils";
import { docToMarkdown, toVisual } from "./markdown";
import { matchItems, SlashMenu, type SlashItem } from "./slash-menu";
import "@/components/problem-body-editor/editor.css";
import "./rich-editor.css";

/** `$x^2$` typed in the text becomes a formula at the closing dollar. */
const MathTyping = Extension.create({
  name: "mathTyping",
  addInputRules() {
    return [
      new InputRule({
        find: /(?<![\\$])\$([^\s$](?:[^$]*[^\s$\\])?)\$$/,
        handler: ({ state, range, match }) => {
          state.tr.replaceWith(range.from, range.to, state.schema.nodes.mathInline!.create({ latex: match[1] }));
        },
      }),
    ];
  },
});

const extensions = [
  Document,
  Paragraph,
  Text,
  Heading,
  BulletList,
  OrderedList,
  ListItem,
  ListKeymap,
  Blockquote,
  HorizontalRule,
  HardBreak,
  BoldMark,
  ItalicMark,
  Strike,
  CodeMark,
  LinkMark.configure({ openOnClick: false, defaultProtocol: "https" }),
  MathInline,
  MathDisplay,
  MathTyping,
  ImageNode,
  UndoRedo,
  Gapcursor,
  Dropcursor,
  ActiveMathfield,
];

/** Formatting inside the text; other ids in the menu belong to the page. */
const FORMATS: (SlashItem & { run: (e: Editor) => void })[] = [
  { id: "h2", label: "Sarlavha", hint: "##", icon: Heading2, words: "sarlavha heading", run: (e) => void e.chain().focus().setNode("heading", { level: 2 }).run() },
  { id: "h3", label: "Kichik sarlavha", hint: "###", icon: Heading3, words: "kichik sarlavha heading", run: (e) => void e.chain().focus().setNode("heading", { level: 3 }).run() },
  { id: "ul", label: "Ro'yxat", hint: "-", icon: List, words: "royxat list", run: (e) => void e.chain().focus().toggleBulletList().run() },
  { id: "ol", label: "Raqamli ro'yxat", hint: "1.", icon: ListOrdered, words: "raqamli royxat list", run: (e) => void e.chain().focus().toggleOrderedList().run() },
  { id: "math", label: "Formula", hint: "$…$", icon: Sigma, words: "formula math latex", run: (e) => insertMath(e, "mathInline") },
  { id: "mathblock", label: "Formula, alohida qatorda", icon: Sigma, words: "formula qator math latex", run: (e) => insertMath(e, "mathDisplay") },
  { id: "image", label: "Rasm", icon: ImagePlus, words: "rasm image", run: () => {} },
  { id: "quote", label: "Iqtibos", hint: ">", icon: Quote, words: "iqtibos quote", run: (e) => void e.chain().focus().toggleBlockquote().run() },
  { id: "hr", label: "Chiziq", hint: "---", icon: Minus, words: "chiziq ajratgich line", run: (e) => void e.chain().focus().setHorizontalRule().run() },
];

function insertMath(editor: Editor, type: "mathInline" | "mathDisplay") {
  editor.chain().focus().insertContent({ type, attrs: { latex: "", justInserted: true } }).run();
}

export interface RichEditorProps {
  value: string;
  onChange: (md: string) => void;
  /** Where the caret starts; a point is a click on the text being opened. */
  caret: "start" | "end" | { x: number; y: number };
  uploadPrefix: string;
  r2Base: string;
  placeholder: string;
  /** Page blocks offered in the "/" menu. */
  blocks: SlashItem[];
  /** One was picked: the text before and after the line it was picked on. */
  onBlock: (id: string, before: string, after: string) => void;
  /** Plain text pasted on an empty line; true = the page took it. */
  onPasteLine: (text: string, before: string, after: string) => boolean;
  /** An arrow key left the text. */
  onLeave: (dir: -1 | 1) => void;
  /** Backspace with nothing written. */
  onEmptyBackspace: () => void;
}

interface Slash {
  from: number;
  query: string;
  x: number;
  y: number;
  bottom: number;
}

/** "/word" right before the caret. */
function findSlash(editor: Editor): Slash | null {
  const { empty, $from } = editor.state.selection;
  if (!empty || !$from.parent.isTextblock) return null;
  const text = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
  const m = /(?:^|\s)\/([\p{L}\p{N}'’‘]*)$/u.exec(text);
  if (!m) return null;
  const from = $from.pos - m[1]!.length - 1;
  const at = editor.view.coordsAtPos(from);
  return { from, query: m[1]!, x: at.left, y: at.top, bottom: at.bottom };
}

export function RichEditor(props: RichEditorProps) {
  const { value, caret, r2Base, uploadPrefix, placeholder, blocks } = props;
  const [slash, setSlash] = useState<Slash | null>(null);
  const [active, setActive] = useState(0);
  const [mathOpen, setMathOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  /** The "/" the author waved away with Escape. */
  const dismissed = useRef<number | null>(null);

  const items = useMemo(() => {
    if (!slash) return [];
    return matchItems([...blocks, ...FORMATS], slash.query);
  }, [slash, blocks]);

  const serialize = useCallback(
    (nodes?: PMNode[]) => {
      const json = nodes ? { type: "doc", content: nodes.map((n) => n.toJSON()) } : null;
      return (e: Editor) => relativizeImageRefs(docToMarkdown(json ?? e.getJSON()), r2Base);
    },
    [r2Base]
  );

  /** The text on both sides of the caret's top-level block, that block left out when empty. */
  const around = (e: Editor): [string, string] => {
    const { doc, selection } = e.state;
    const index = selection.$from.index(0);
    const before: PMNode[] = [];
    const after: PMNode[] = [];
    doc.forEach((n, _, i) => {
      if (i < index || (i === index && (n.content.size > 0 || n.isAtom))) before.push(n);
      else if (i > index) after.push(n);
    });
    return [serialize(before)(e), serialize(after)(e)];
  };

  async function upload(e: Editor, file: File, pos?: number) {
    const tooBig = imageSizeError(file);
    if (tooBig) return toast(tooBig, "error");
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("prefix", uploadPrefix);
      const res = await uploadImageAction(fd);
      if (!("success" in res) || !res.success) return toast(("error" in res && res.error) || "Yuklab bo'lmadi", "error");
      if (e.isDestroyed) return;
      const image = { type: "image", attrs: { src: res.publicUrl, alt: file.name } };
      const at = Math.min(pos ?? e.state.selection.from, e.state.doc.content.size);
      e.chain().insertContentAt(at, image).run();
    } catch (err) {
      toast(actionErrorMessage(err, "Yuklab bo'lmadi"), "error");
    } finally {
      setUploading(false);
    }
  }

  function pick(e: Editor, item: SlashItem) {
    const s = findSlash(e);
    if (s) e.chain().focus().deleteRange({ from: s.from, to: e.state.selection.from }).run();
    setSlash(null);
    const format = FORMATS.find((f) => f.id === item.id);
    if (item.id === "image") fileRef.current?.click();
    else if (format) format.run(e);
    else props.onBlock(item.id, ...around(e));
  }

  // The editor is created once; its handlers read the latest render here.
  const live = useRef({ props, slash, items, active, pick, around, upload, serialize });
  useEffect(() => {
    live.current = { props, slash, items, active, pick, around, upload, serialize };
  });

  const editor = useEditor({
    extensions,
    content: toVisual(resolveImageRefs(value, r2Base)) ?? undefined,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: "pbe-content prose lesson focus:outline-none",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Matn",
        style: `--ph:${JSON.stringify(placeholder)}`,
      },
      handleKeyDown(view, event) {
        const { slash, items, active, pick, props } = live.current;
        const e = editorRef.current;
        if (!e) return false;
        if (slash && items.length > 0) {
          const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
          if (step) setActive((active + step + items.length) % items.length);
          else if (event.key === "Enter" || event.key === "Tab") pick(e, items[active] ?? items[0]!);
          else if (event.key === "Escape") {
            dismissed.current = slash.from;
            setSlash(null);
          } else return false;
          event.preventDefault();
          return true;
        }
        const { $from, empty } = view.state.selection;
        if (event.key === "Backspace" && e.isEmpty && $from.parent.type.name === "paragraph" && $from.depth === 1) {
          props.onEmptyBackspace();
          return true;
        }
        if (!empty || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false;
        const last = view.state.doc.childCount - 1;
        if (event.key === "ArrowUp" && $from.index(0) === 0 && view.endOfTextblock("up")) props.onLeave(-1);
        else if (event.key === "ArrowDown" && $from.index(0) === last && view.endOfTextblock("down")) props.onLeave(1);
        else return false;
        return true;
      },
      // Pasted plain text is markdown: formulas, lists and headings arrive as such.
      clipboardTextParser(text, _context, _plain, view) {
        const doc = toVisual(text);
        if (doc) return new Slice(PMNode.fromJSON(view.state.schema, doc).content, 1, 1);
        const lines = text.split(/\n+/).map((line) => ({
          type: "paragraph",
          ...(line && { content: [{ type: "text", text: line }] }),
        }));
        return new Slice(PMNode.fromJSON(view.state.schema, { type: "doc", content: lines }).content, 1, 1);
      },
      handlePaste(view, event) {
        const { props, around, upload } = live.current;
        const e = editorRef.current;
        if (!e) return false;
        const file = [...(event.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
        if (file) {
          void upload(e, file);
          return true;
        }
        const { $from } = view.state.selection;
        if ($from.depth !== 1 || $from.parent.content.size > 0) return false;
        return props.onPasteLine(event.clipboardData?.getData("text/plain").trim() ?? "", ...around(e));
      },
      handleDrop(view, event) {
        const file = [...(event.dataTransfer?.files ?? [])].find((f) => f.type.startsWith("image/"));
        const e = editorRef.current;
        if (!file || !e) return false;
        event.preventDefault();
        void live.current.upload(e, file, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
        return true;
      },
    },
    onUpdate({ editor }) {
      live.current.props.onChange(live.current.serialize()(editor));
    },
    onTransaction({ editor }) {
      const next = findSlash(editor);
      if (next === null) dismissed.current = null;
      setSlash(next && next.from !== dismissed.current ? next : null);
      setActive(0);
    },
    onBlur() {
      setSlash(null);
    },
  });
  const editorRef = useRef<Editor | null>(null);

  // Put the caret where the author clicked, once the text is on the page.
  const start = useRef(caret);
  useEffect(() => {
    editorRef.current = editor;
    if (!editor) return;
    const frame = requestAnimationFrame(() => {
      if (editor.isDestroyed) return;
      const at = start.current;
      const pos = typeof at === "object" ? editor.view.posAtCoords({ left: at.x, top: at.y })?.pos : at;
      editor.commands.focus(pos ?? "end", { scrollIntoView: typeof at !== "object" });
    });
    return () => cancelAnimationFrame(frame);
  }, [editor]);

  return (
    <div
      ref={rootRef}
      className="relative"
      onFocus={(e) => setMathOpen(isFormula(e.target))}
      onBlur={(e) => {
        if (!isFormula(e.relatedTarget)) setMathOpen(false);
      }}
    >
      {editor ? <EditorContent editor={editor} /> : <div className="h-[27px]" />}
      {editor && <SelectionBubble editor={editor} />}
      {editor && mathOpen && (
        <div
          data-formula-tool
          className="pane popin absolute bottom-full left-0 z-20 mb-2 max-w-full overflow-x-auto p-1 [scrollbar-width:none]"
        >
          <FormulaToolbar editor={editor} />
        </div>
      )}
      {uploading && (
        <p role="status" className="mt-2 flex items-center gap-2 text-[12.5px] text-ink3">
          <span className="spin" aria-hidden />
          Rasm yuklanmoqda…
        </p>
      )}
      <input
        ref={fileRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="sr-only"
        aria-label="Rasm fayli"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file && editor) void upload(editor, file);
        }}
      />
      {slash && items.length > 0 && (
        <SlashMenu
          items={items}
          active={active}
          at={slash}
          onHover={setActive}
          onPick={(item) => editor && pick(editor, item)}
        />
      )}
    </div>
  );
}

const isFormula = (el: EventTarget | null) =>
  el instanceof Element && el.closest("math-field, [data-formula-tool]") !== null;

const hasText: BubbleMenuProps["shouldShow"] = ({ state, editor }) =>
  editor.isEditable &&
  !state.selection.empty &&
  state.doc.textBetween(state.selection.from, state.selection.to).trim() !== "";

/** Bold, italic, link… over selected text. */
function SelectionBubble({ editor }: { editor: Editor }) {
  const [href, setHref] = useState<string | null>(null);
  // Must keep its identity: the menu updates the editor whenever it changes.
  const options = useMemo(
    (): BubbleMenuProps["options"] => ({ placement: "top", offset: 8, onHide: () => setHref(null) }),
    []
  );
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      link: e.isActive("link"),
      heading: e.isActive("heading", { level: 2 }),
      bulletList: e.isActive("bulletList"),
    }),
  });
  const run = () => editor.chain().focus();
  const tools = [
    { key: "bold", label: "Qalin", icon: Bold, act: () => run().toggleBold().run() },
    { key: "italic", label: "Kursiv", icon: Italic, act: () => run().toggleItalic().run() },
    { key: "strike", label: "Ustidan chizilgan", icon: Strikethrough, act: () => run().toggleStrike().run() },
    { key: "code", label: "Kod", icon: Code, act: () => run().toggleCode().run() },
    { key: "heading", label: "Sarlavha", icon: Heading2, act: () => run().toggleHeading({ level: 2 }).run() },
    { key: "bulletList", label: "Ro'yxat", icon: List, act: () => run().toggleBulletList().run() },
    {
      key: "link",
      label: "Havola",
      icon: LinkIcon,
      act: () => setHref(String(editor.getAttributes("link").href ?? "")),
    },
  ] as const;
  function applyLink() {
    const url = href?.trim();
    const chain = run().extendMarkRange("link");
    if (url) chain.setLink({ href: /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}` }).run();
    else chain.unsetLink().run();
    setHref(null);
  }
  return (
    <BubbleMenu
      editor={editor}
      shouldShow={hasText}
      options={options}
      className="pane z-30 flex items-center gap-0.5 p-1"
    >
      {href === null ? (
        tools.map(({ key, label, icon: Icon, act }) => (
          <button
            key={key}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={on[key]}
            onMouseDown={(e) => e.preventDefault()}
            onClick={act}
            className={cn(
              "flex size-8 items-center justify-center rounded-[6px] text-ink2 hover:bg-s3 hover:text-ink max-md:size-10 [&_svg]:size-4",
              on[key] && "bg-acc-soft text-acc-ink"
            )}
          >
            <Icon />
          </button>
        ))
      ) : (
        <input
          autoFocus
          aria-label="Havola manzili"
          placeholder="https://… va Enter"
          value={href}
          onChange={(e) => setHref(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              applyLink();
            } else if (e.key === "Escape") {
              setHref(null);
              editor.commands.focus();
            }
          }}
          className="inp h-8! w-64 border-0! bg-transparent! shadow-none! max-md:text-base"
        />
      )}
    </BubbleMenu>
  );
}
