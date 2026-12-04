/**
 * Keyboard glue for the Notion-style UI.
 *
 * - While the "/" menu is open it registers `storage.menuKeys`; arrow keys,
 *   Enter, Tab and Escape go to the menu instead of the document.
 * - Alt+↑ / Alt+↓ move the top-level block under the caret.
 * - Mod+K asks the bubble toolbar to open its link field.
 */

import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey, Selection } from "@tiptap/pm/state";

export interface BlockKeysStorage {
  /** Set by the open slash menu; returns true when it handled the key. */
  menuKeys: ((event: KeyboardEvent) => boolean) | null;
  /** Incremented on Mod+K; the bubble toolbar watches it. */
  linkRequest: number;
}

export function blockKeysStorage(editor: Editor): BlockKeysStorage {
  return (editor.storage as unknown as { blockKeys: BlockKeysStorage }).blockKeys;
}

/** Move the top-level block containing the selection one step up or down. */
export function moveBlock(editor: Editor, dir: -1 | 1, at?: number): boolean {
  const { state, view } = editor;
  const pos = at ?? state.selection.from;
  const $pos = state.doc.resolve(Math.min(pos, state.doc.content.size));
  const index = Math.min($pos.index(0), state.doc.childCount - 1);
  const target = index + dir;
  if (target < 0 || target >= state.doc.childCount) return false;

  const node = state.doc.child(index);
  let start = 0;
  for (let i = 0; i < index; i++) start += state.doc.child(i).nodeSize;
  const other = state.doc.child(target);

  const tr = state.tr.delete(start, start + node.nodeSize);
  const insertAt = dir === -1 ? start - other.nodeSize : start + other.nodeSize;
  tr.insert(insertAt, node);
  // Keep the caret inside the moved block.
  const offset = Math.max(1, Math.min(pos - start, node.nodeSize - 1));
  tr.setSelection(Selection.near(tr.doc.resolve(Math.min(insertAt + offset, tr.doc.content.size))));
  view.dispatch(tr.scrollIntoView());
  return true;
}

export const BlockKeys = Extension.create<Record<string, never>, BlockKeysStorage>({
  name: "blockKeys",

  addStorage() {
    return { menuKeys: null, linkRequest: 0 };
  },

  addKeyboardShortcuts() {
    return {
      "Alt-ArrowUp": () => moveBlock(this.editor, -1),
      "Alt-ArrowDown": () => moveBlock(this.editor, 1),
      "Mod-k": () => {
        if (this.editor.state.selection.empty && !this.editor.isActive("link")) return false;
        this.storage.linkRequest += 1;
        // Nudge React listeners (useEditorState) with an empty transaction.
        this.editor.view.dispatch(this.editor.state.tr.setMeta("blockKeys", "link"));
        return true;
      },
    };
  },

  addProseMirrorPlugins() {
    const storage = this.storage;
    return [
      new Plugin({
        key: new PluginKey("blockKeys"),
        props: {
          handleKeyDown: (_view, event) => storage.menuKeys?.(event) ?? false,
        },
      }),
    ];
  },
});
