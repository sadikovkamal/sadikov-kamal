"use client";

/**
 * Shared React node-view for both math nodes. The `display` flag (derived from
 * the node type) only toggles layout — inline atom vs. own-line block.
 *
 * Three states:
 *   - rest:  KaTeX markup (dangerouslySetInnerHTML), clickable → enters edit.
 *   - edit (visual):  <MathField> (MathLive). Commit (Enter/blur) writes the
 *                     latex attr; Escape reverts to the value held on entry.
 *   - edit (raw):     a text input bound to the raw latex — the MANDATORY
 *                     escape hatch for formulas MathLive can't open visually,
 *                     toggled by a "</> LaTeX" affordance.
 *
 * The whole editing surface is contentEditable={false} so ProseMirror treats
 * the atom as opaque and never tries to manage MathLive's internals.
 *
 * A fresh empty node carries the transient attr `justInserted` (see the node
 * specs). When present we mount straight into visual-edit with autofocus and
 * clear the flag, so inserting a formula immediately drops the cursor inside it
 * (the MathType feel). `justInserted` has a default and is never serialized.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import type { MathfieldElement } from "mathlive";
import { MathField } from "./mathfield";
import { renderKatex } from "./katex-render";
import type { ActiveMathfieldStorage } from "../schema/extensions";

type EditMode = "none" | "visual" | "raw";

/**
 * Freshly-inserted nodes whose "open straight into editing" has already been
 * consumed. Tracked here instead of clearing the `justInserted` attr on
 * mount: that needed a transaction dispatched from an effect, which made
 * TipTap call flushSync mid-lifecycle (a React warning) — and dispatching it
 * any later re-renders the node view under the open MathLive field. The attr
 * itself is cleared with the first commit/cancel, from an event handler.
 */
const consumedInserts = new WeakSet<object>();

export function MathNodeView({
  node,
  updateAttributes,
  deleteNode,
  editor,
  getPos,
}: NodeViewProps) {
  const display = node.type.name === "mathDisplay";
  const latex: string = node.attrs.latex ?? "";
  const justInserted: boolean =
    Boolean(node.attrs.justInserted) && !consumedInserts.has(node);

  // Draft holds the in-progress value while editing; committed on Enter/blur.
  const [draft, setDraft] = useState(latex);
  const [mode, setMode] = useState<EditMode>(justInserted ? "visual" : "none");
  // The value to restore if the user cancels (Escape).
  const revertRef = useRef(latex);
  // Set while the MathField is being torn down on purpose (commit, Escape,
  // or the switch to raw LaTeX). Chromium fires `focusout` for a removed
  // element, which would otherwise run the blur-commit again — saving the
  // draft the user just cancelled, or committing twice. Cleared when a
  // field takes focus again.
  const closingFieldRef = useRef(false);

  // The one-shot flag is consumed by this mount: a view re-created for the
  // same node must not reopen editing.
  useEffect(() => {
    consumedInserts.add(node);
    // Mount-only, for the node this view was created with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const editable = editor?.isEditable ?? true;

  // ── Active-field registry (so the top toolbar can insert into THIS field) ──
  // The MathLive element this view currently owns while editing.
  const myFieldRef = useRef<MathfieldElement | null>(null);
  const getStorage = (): ActiveMathfieldStorage | undefined => {
    if (!editor) return undefined;
    return (
      editor.storage as unknown as Record<string, ActiveMathfieldStorage>
    ).activeMathfield;
  };
  const registerActiveField = (field: MathfieldElement) => {
    closingFieldRef.current = false;
    myFieldRef.current = field;
    const s = getStorage();
    if (s) s.field = field;
  };
  const clearActiveField = () => {
    const s = getStorage();
    if (s && s.field === myFieldRef.current) s.field = null;
    myFieldRef.current = null;
  };

  // Drop the registration if this view unmounts mid-edit (formula removed).
  useEffect(() => clearActiveField, []); // eslint-disable-line react-hooks/exhaustive-deps

  function enterEdit(next: EditMode) {
    if (!editable) return;
    closingFieldRef.current = false;
    revertRef.current = latex;
    setDraft(latex);
    setMode(next);
  }

  /**
   * `value` is the field's own current content when the caller has it (the
   * MathLive wrapper always does). The `draft` state can lag a keystroke or
   * two behind a fast typist — Enter right after typing would otherwise
   * commit a truncated formula, or delete it as "empty".
   */
  function commit(value: string = draft) {
    // Leaving on purpose: the field is about to unmount, and browsers that
    // fire `focusout` for a removed element must not commit a second time.
    closingFieldRef.current = true;
    clearActiveField();
    // Unfilled MathLive placeholders aren't KaTeX-renderable — strip them so a
    // partially-filled template (e.g. `\frac{5}{\placeholder{}}`) still renders
    // and a fully-empty one collapses to nothing (deleted below).
    const cleaned = value.replace(/\\placeholder\{\}/g, "");
    // An empty formula must never persist — it would serialize to a bare `$$`
    // and corrupt the surrounding markdown on re-parse. Remove it instead.
    if (cleaned.trim() === "") {
      deleteNode();
      return;
    }
    clearInsertFlag();
    if (cleaned !== latex) {
      updateAttributes({ latex: cleaned, justInserted: false });
    }
    setMode("none");
  }

  /**
   * Clear the one-shot `justInserted` attr outside the undo history: were it
   * part of the first commit, undoing that commit would bring back a node
   * that opens straight into an empty field (and is deleted on blur).
   */
  function clearInsertFlag() {
    if (!node.attrs.justInserted || !editor) return;
    const pos = getPos();
    if (typeof pos !== "number") return;
    editor.view.dispatch(
      editor.state.tr.setNodeAttribute(pos, "justInserted", false).setMeta("addToHistory", false)
    );
  }

  function cancel() {
    closingFieldRef.current = true;
    clearActiveField();
    // A freshly-inserted formula that was never filled → remove it entirely.
    if (revertRef.current.trim() === "") {
      deleteNode();
      return;
    }
    setDraft(revertRef.current);
    clearInsertFlag();
    setMode("none");
    // Return focus to the editor surface after cancelling.
    editor?.commands.focus();
  }

  const restMarkup = useMemo(() => {
    if (!latex.trim()) return null;
    return renderKatex(latex, display);
  }, [latex, display]);

  // ── Rest state ─────────────────────────────────────────────────────────
  if (mode === "none") {
    return (
      <NodeViewWrapper
        as={display ? "div" : "span"}
        className={
          display
            ? "pbe-math pbe-math-display my-3 block text-center"
            : "pbe-math pbe-math-inline inline-block"
        }
        data-math-display={display ? "" : undefined}
        data-math-inline={display ? undefined : ""}
      >
        <span
          contentEditable={false}
          role="button"
          tabIndex={0}
          className="cursor-pointer rounded-[4px] outline-none"
          onClick={() => enterEdit("visual")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              enterEdit("visual");
            }
          }}
          aria-label={
            latex.trim()
              ? `Formulani tahrirlash: ${latex}`
              : "Bo'sh formula — tahrirlash uchun bosing"
          }
        >
          {restMarkup ? (
            <span dangerouslySetInnerHTML={{ __html: restMarkup }} />
          ) : (
            // Empty formula → faint, clickable placeholder.
            <span className="math px-1 text-ink3 select-none">fx</span>
          )}
        </span>
      </NodeViewWrapper>
    );
  }

  // ── Edit states (visual / raw) ───────────────────────────────────────────
  return (
    <NodeViewWrapper
      as={display ? "div" : "span"}
      className={
        display
          ? "pbe-math pbe-math-display my-3 block"
          : "pbe-math pbe-math-inline inline-block"
      }
      data-math-display={display ? "" : undefined}
      data-math-inline={display ? undefined : ""}
    >
      <span
        contentEditable={false}
        className="inline-flex max-w-full flex-col gap-1 rounded-[8px] border border-acc bg-bg p-1 align-middle shadow-[0_0_0_3px_var(--g-acc-soft)]"
      >
        {mode === "visual" ? (
          <MathField
            latex={draft}
            display={display}
            autoFocus
            onChange={setDraft}
            onCommit={commit}
            onCancel={cancel}
            onFocusField={registerActiveField}
            onBlurField={(relatedTarget, value) => {
              // Focus moved to a formula-toolbar control → keep this field open
              // (the toolbar is about to insert here and refocus it). Otherwise
              // the user clicked away, so commit.
              const el = relatedTarget as HTMLElement | null;
              if (el?.closest?.("[data-formula-tool]")) return;
              if (closingFieldRef.current) return;
              commit(value);
            }}
          />
        ) : (
          <input
            type="text"
            autoFocus
            value={draft}
            spellCheck={false}
            className="mono min-w-40 rounded-[6px] border border-line2 bg-s1 px-2 py-1.5 text-base text-acc-ink outline-none focus-visible:border-acc md:text-[13px]"
            placeholder="LaTeX kodi…"
            aria-label="LaTeX kodi"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => commit()}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                cancel();
              }
            }}
          />
        )}

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 pb-0.5 text-[11.5px] text-ink3">
          <button
            type="button"
            // Mouse-down (not click) so the field's focusout/commit doesn't
            // fire and close editing before the toggle runs.
            onMouseDown={(e) => {
              e.preventDefault();
              if (mode === "visual") closingFieldRef.current = true;
              setMode(mode === "visual" ? "raw" : "visual");
            }}
            className={
              "mono inline-flex h-6 items-center rounded-[5px] border px-1.5 text-[11px] transition-colors " +
              (mode === "raw"
                ? "border-transparent bg-acc-soft text-acc-ink"
                : "border-line2 bg-s2 text-ink2 hover:text-ink")
            }
            aria-pressed={mode === "raw"}
            title="LaTeX kodini to'g'ridan-to'g'ri tahrirlash"
          >
            {"</> LaTeX"}
          </button>
          <span className="hidden items-center gap-1 sm:inline-flex">
            <span className="kbd h-[18px] min-w-[18px] text-[10px]">↵</span>
            tayyor
            <span className="kbd ml-1 h-[18px] text-[10px]">Esc</span>
            bekor
          </span>
        </div>
      </span>
    </NodeViewWrapper>
  );
}
