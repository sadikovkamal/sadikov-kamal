import { createContext, useContext, useSyncExternalStore } from "react";
import {
  applyOp,
  listsOf,
  patchStep,
  stepCount,
  type BankView,
  type CourseDocData,
  type DocLevel,
  type DocOp,
  type DocStep,
  type Place,
} from "@/lib/courses/doc";
import type { SaveResult } from "./actions";

/** Where the caret goes when a text block opens. */
export type Caret = "start" | "end" | { x: number; y: number };
export type PanelKind = "bank" | "test" | "problem" | "video";

interface State {
  doc: CourseDocData;
  /** The text block being written. */
  editing: { id: string; caret: Caret } | null;
  /** The form open between two blocks. */
  panel: { kind: PanelKind; pointId: string; after: Place } | null;
  /** Text blocks edited as markdown at the author's wish. */
  source: ReadonlySet<string>;
  open: ReadonlySet<string>;
  save: "saved" | "saving" | "retrying" | { error: string };
}

const TEXT_DELAY = 800;
const MAX_BATCH = 20;
/** Server actions take 1 MB; long texts go in several requests. */
const MAX_BATCH_CHARS = 300_000;

/** Courses changed here whose page may still be cached by the router. */
const stale = new Set<string>();
/** Editors left with unsaved edits; coming back picks them up. */
const unsaved = new Map<string, DocStore>();

const newText = (bodyMd = ""): DocStep => ({
  id: crypto.randomUUID(),
  kind: "text",
  bodyMd,
  videoUrl: null,
  bank: null,
  maxPoints: null,
  dueAt: null,
  hidden: false,
  draft: bodyMd === "",
});

/**
 * The open course: what is on the page, and the queue of edits on their
 * way to the server. Edits show at once; the queue keeps their order,
 * survives a lost connection and leaving the page.
 */
export class DocStore {
  private state: State;
  private listeners = new Set<() => void>();
  private queue: DocOp[] = [];
  /** How many ops at the head of the queue are being sent (don't touch those). */
  private sending = 0;
  private timer: { at: number; id: ReturnType<typeof setTimeout> } | null = null;
  private failures = 0;
  private resync = false;
  /** The server copy last handed over by the page. */
  private seed: CourseDocData;
  /** Given by the page: load the course from the server again; show a refusal. */
  private reload: () => void = () => {};
  private onError: (message: string) => void = () => {};

  constructor(
    doc: CourseDocData,
    private send: (ops: DocOp[]) => Promise<SaveResult>
  ) {
    const small = stepCount(doc.chapters.flatMap((c) => c.stages.flatMap((s) => s.points))) <= 40;
    this.seed = doc;
    this.state = {
      doc,
      editing: null,
      panel: null,
      source: new Set(),
      open: new Set((small ? doc.chapters : doc.chapters.slice(0, 1)).map((c) => c.id)),
      save: "saved",
    };
  }

  static for(doc: CourseDocData, send: (ops: DocOp[]) => Promise<SaveResult>) {
    return unsaved.get(doc.id) ?? new DocStore(doc, send);
  }

  get = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  private set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  /** The page (re)opened: reload if the router may have served an old copy. */
  mounted(reload: () => void, onError: (message: string) => void) {
    this.reload = reload;
    this.onError = onError;
    if (stale.delete(this.state.doc.id)) {
      this.resync = true;
      if (this.queue.length === 0) this.reload();
    }
  }

  /** A fresh copy came from the server; taken only when one was asked for. */
  received(doc: CourseDocData) {
    if (doc === this.seed) return;
    this.seed = doc;
    if (!this.resync || this.queue.length > 0 || this.state.panel) return;
    if (this.steps().some((s) => s.draft && s.id === this.state.editing?.id)) return;
    this.resync = false;
    this.set({ doc, editing: null });
  }

  // ---- reading ---------------------------------------------------------

  private steps() {
    return this.state.doc.chapters.flatMap((c) => c.stages.flatMap((s) => s.points.flatMap((p) => p.steps)));
  }
  step(id: string) {
    return this.steps().find((s) => s.id === id);
  }
  /** The parent, and the place, of a node. */
  locate(level: DocLevel, id: string) {
    const list = listsOf(this.state.doc, level).find((l) => l.ids.includes(id));
    if (!list) return null;
    const index = list.ids.indexOf(id);
    return { ...list, index, prev: list.ids[index - 1] ?? null, next: list.ids[index + 1] ?? null };
  }

  // ---- editing ---------------------------------------------------------

  edit(id: string | null, caret: Caret = "end") {
    // An empty line that was never written on leaves no trace.
    let doc = this.state.doc;
    for (const s of this.steps()) if (s.draft && s.id !== id) doc = applyOp(doc, { type: "delete", level: "step", id: s.id });
    if (id === null && this.state.editing === null && doc === this.state.doc) return;
    this.set({ doc, editing: id === null ? null : { id, caret } });
  }

  /** Apply an edit here and queue it for the server. */
  apply(op: DocOp, delay = 0) {
    this.set({ doc: applyOp(this.state.doc, op) });
    this.enqueue(op, delay);
  }

  /** The nearest saved sibling before a place: the server doesn't know drafts. */
  private savedPlace(pointId: string, after: Place): Place {
    const list = listsOf(this.state.doc, "step").find((l) => l.parentId === pointId);
    if (!list || after === null || after === "start") return after;
    for (let i = list.ids.indexOf(after); i >= 0; i--) if (!list.drafts.has(list.ids[i]!)) return list.ids[i]!;
    return "start";
  }

  private addSteps(pointId: string, after: Place, steps: DocStep[]) {
    const place = this.savedPlace(pointId, after);
    this.set({ doc: applyOp(this.state.doc, { type: "addSteps", pointId, after, steps }) });
    const saved = steps.filter((s) => !s.draft);
    if (saved.length) this.enqueue({ type: "addSteps", pointId, after: place, steps: saved });
  }

  /** An empty line to write on. */
  addText(pointId: string, after: Place) {
    const step = newText();
    this.edit(null);
    this.addSteps(pointId, after, [step]);
    this.set({ editing: { id: step.id, caret: "end" }, panel: null });
  }

  addVideo(pointId: string, after: Place, videoUrl: string) {
    const step: DocStep = { ...newText(), kind: "video", videoUrl, draft: false };
    this.addSteps(pointId, after, [step]);
    this.set({ panel: null });
    return step.id;
  }

  addBank(pointId: string, after: Place, items: BankView[]) {
    const steps = items.map(
      (bank): DocStep => ({ ...newText(), kind: bank.kind, bank, maxPoints: bank.kind === "problem" ? 5 : 1, draft: false })
    );
    this.addSteps(pointId, after, steps);
    this.set({ panel: null });
    return steps.at(-1)!.id;
  }

  setText(id: string, bodyMd: string) {
    const step = this.step(id);
    if (!step || step.bodyMd === bodyMd) return;
    if (!step.draft) return this.apply({ type: "step", id, bodyMd }, TEXT_DELAY);
    // "/vid…" is the author choosing a block, not text.
    if (/^\s*(\/\S*)?\s*$/.test(bodyMd)) return;
    // The first letters make the line a step.
    const at = this.locate("step", id)!;
    const after = at.prev === null ? "start" : this.savedPlace(at.parentId, at.prev);
    this.set({ doc: patchStep(this.state.doc, (s) => s.id === id, { bodyMd, draft: false }) });
    this.enqueue({ type: "addSteps", pointId: at.parentId, after, steps: [this.step(id)!] }, TEXT_DELAY);
  }

  /**
   * Cut a text at the caret so that something can go in between. Returns
   * the place for it.
   */
  split(id: string, before: string, rest: string): { pointId: string; after: Place } {
    const at = this.locate("step", id)!;
    if (!before.trim() && rest.trim()) {
      this.setText(id, rest);
      return { pointId: at.parentId, after: at.prev ?? "start" };
    }
    this.setText(id, before);
    if (rest.trim()) this.addSteps(at.parentId, id, [newText(rest)]);
    // An empty line vanishes: what comes takes its place.
    if (!before.trim()) {
      this.remove("step", id);
      return { pointId: at.parentId, after: at.prev ?? "start" };
    }
    this.set({ editing: null });
    return { pointId: at.parentId, after: id };
  }

  addNode(level: "chapter" | "stage" | "point", parentId: string, after: Place): string {
    const id = crypto.randomUUID();
    this.edit(null);
    this.apply({ type: "add", level, id, parentId, after, title: "" });
    this.set({
      panel: null,
      open: new Set([...this.state.open, level === "chapter" ? id : level === "stage" ? parentId : ""]),
    });
    return id;
  }

  move(level: DocLevel, id: string, parentId: string, after: Place) {
    if (after === id) return;
    const at = this.locate(level, id);
    if (!at || (at.parentId === parentId && (at.prev ?? "start") === after)) return;
    const op: DocOp = { type: "move", level, id, parentId, after };
    const place = level === "step" ? this.savedPlace(parentId, after) : after;
    this.set({ doc: applyOp(this.state.doc, op) });
    if (level === "step" && this.step(id)?.draft) return;
    this.enqueue({ ...op, after: place });
  }

  /** One place up or down; from the edge into the neighbouring parent. */
  shift(level: DocLevel, id: string, by: -1 | 1) {
    const target = this.shiftTarget(level, id, by);
    if (target) this.move(level, id, target.parentId, target.after);
  }
  shiftTarget(level: DocLevel, id: string, by: -1 | 1): { parentId: string; after: Place } | null {
    const lists = listsOf(this.state.doc, level);
    const l = lists.findIndex((x) => x.ids.includes(id));
    const list = lists[l];
    if (!list) return null;
    const i = list.ids.indexOf(id);
    if (by === -1 && i > 0) return { parentId: list.parentId, after: list.ids[i - 2] ?? "start" };
    if (by === 1 && i < list.ids.length - 1) return { parentId: list.parentId, after: list.ids[i + 1]! };
    const next = lists[l + by];
    return next ? { parentId: next.parentId, after: by === 1 ? "start" : (next.ids.at(-1) ?? "start") } : null;
  }

  remove(level: DocLevel, id: string) {
    const draft = level === "step" && this.step(id)?.draft;
    const op: DocOp = { type: "delete", level, id };
    this.set({ doc: applyOp(this.state.doc, op), panel: null });
    if (this.state.editing && !this.step(this.state.editing.id)) this.set({ editing: null });
    if (!draft) this.enqueue(op);
  }

  /** A bank item was edited: show it wherever the course uses it. */
  bankChanged(bank: BankView) {
    this.set({ doc: patchStep(this.state.doc, (s) => s.bank?.id === bank.id, { bank }) });
    stale.add(this.state.doc.id);
  }

  setPanel(panel: State["panel"]) {
    if (panel) this.edit(null);
    this.set({ panel });
  }
  setSource(id: string, on: boolean) {
    const source = new Set(this.state.source);
    if (on) source.add(id);
    else source.delete(id);
    this.set({ source, editing: { id, caret: "start" } });
  }
  setOpen(ids: string[], open: boolean) {
    const next = new Set(this.state.open);
    for (const id of ids) if (open) next.add(id); else next.delete(id);
    this.set({ open: next });
  }

  // ---- saving ----------------------------------------------------------

  /** Fold a new value into an edit that still waits, if there is one. */
  private merge(op: DocOp): boolean {
    for (let i = this.queue.length - 1; i >= this.sending; i--) {
      const q = this.queue[i]!;
      if (op.type === "step" && q.type === "addSteps" && op.bodyMd !== undefined) {
        if (!q.steps.some((s) => s.id === op.id)) continue;
        const steps = q.steps.map((s) => (s.id === op.id ? { ...s, bodyMd: op.bodyMd! } : s));
        this.queue[i] = { ...q, steps };
        return true;
      }
      const same =
        (op.type === "step" || op.type === "rename" || op.type === "chapter" || op.type === "hide") &&
        q.type === op.type &&
        q.id === op.id;
      if (same) {
        this.queue[i] = { ...q, ...op } as DocOp;
        return true;
      }
    }
    return false;
  }

  private enqueue(op: DocOp, delay = 0) {
    if (!this.merge(op)) this.queue.push(op);
    unsaved.set(this.state.doc.id, this);
    this.set({ save: this.failures ? "retrying" : "saving" });
    this.schedule(delay);
  }

  private schedule(delay: number) {
    const at = Date.now() + delay;
    if (this.timer && this.timer.at <= at) return;
    if (this.timer) clearTimeout(this.timer.id);
    this.timer = { at, id: setTimeout(() => void this.flush(), delay) };
  }

  get dirty() {
    return this.queue.length > 0;
  }

  async flush() {
    if (this.timer) clearTimeout(this.timer.id);
    this.timer = null;
    if (this.sending || this.queue.length === 0) return;
    let n = 0;
    for (let chars = 0; n < Math.min(this.queue.length, MAX_BATCH); n++) {
      chars += JSON.stringify(this.queue[n]).length;
      if (n > 0 && chars > MAX_BATCH_CHARS) break;
    }
    const batch = this.queue.slice(0, n);
    this.sending = n;
    let save: State["save"] = "saved";
    try {
      const res = await this.send(batch);
      this.failures = 0;
      this.resync ||= res.resync;
      if (res.ok) this.queue.splice(0, n);
      else {
        // Refused by a rule: drop that edit, keep the ones after it.
        this.queue.splice(0, res.at + 1);
        // Text stays on the page for the author to mend; the rest is reloaded.
        if (batch[res.at]!.type === "step") save = { error: res.error };
        else this.resync = true;
        this.onError(res.error);
      }
    } catch {
      this.failures++;
      this.sending = 0;
      this.set({ save: "retrying" });
      this.schedule(Math.min(30_000, 1500 * 2 ** this.failures));
      return;
    }
    this.sending = 0;
    stale.add(this.state.doc.id);
    if (this.queue.length > 0) {
      if (typeof save === "object") this.set({ save });
      this.schedule(0);
      return;
    }
    unsaved.delete(this.state.doc.id);
    this.set({ save });
    if (this.resync) this.reload();
  }
}

export const StoreContext = createContext<DocStore | null>(null);

export function useStore(): DocStore {
  return useContext(StoreContext)!;
}

/** Re-renders only when the selected value changes. */
export function useDoc<T>(select: (s: State) => T): T {
  const store = useStore();
  const get = () => select(store.get());
  return useSyncExternalStore(store.subscribe, get, get);
}

// ---- moving the caret between blocks ----------------------------------------

/** Focus a title once it is on the page. */
export function focusTitle(id: string, frames = 10) {
  requestAnimationFrame(() => {
    const el = document.getElementById(`t-${id}`);
    if (el instanceof HTMLTextAreaElement) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    } else if (frames > 0) focusTitle(id, frames - 1);
  });
}

/** Up / down arrow at the edge of a block: on to the next title or text. */
export function leave(store: DocStore, id: string, dir: -1 | 1) {
  const all = [...document.querySelectorAll<HTMLElement>("[data-stop]")];
  const next = all[all.findIndex((el) => el.dataset.stop === id) + dir];
  if (!next) return;
  if (next instanceof HTMLTextAreaElement) {
    next.focus();
    const at = dir === 1 ? 0 : next.value.length;
    next.setSelectionRange(at, at);
  } else store.edit(next.dataset.stop!, dir === 1 ? "start" : "end");
}
