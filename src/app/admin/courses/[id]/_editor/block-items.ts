import { BookOpen, Bookmark, FileText, Library, ListChecks, PlayCircle, Sigma, Type } from "lucide-react";
import type { SlashItem } from "@/components/rich-editor/slash-menu";
import { parseYouTubeId, youTubeWatchUrl } from "@/lib/courses/youtube";
import type { Place } from "@/lib/courses/doc";
import { focusTitle, type DocStore, type PanelKind } from "./store";

/** What can be put on the page, in the "/" menu and behind every "+". */
export const BLOCKS: SlashItem[] = [
  { id: "text", label: "Yangi matn qadami", icon: FileText, words: "matn text qadam" },
  { id: "video", label: "Video", hint: "YouTube", icon: PlayCircle, words: "video youtube" },
  { id: "bank", label: "Bankdan masala yoki test", icon: Library, words: "bank masala test qidirish" },
  { id: "test", label: "Yangi test", icon: ListChecks, words: "test savol yangi" },
  { id: "problem", label: "Yangi masala", icon: Sigma, words: "masala yangi" },
  { id: "point", label: "Bo'lak", icon: Type, words: "bolak qism" },
  { id: "stage", label: "Mavzu", icon: Bookmark, words: "mavzu" },
  { id: "chapter", label: "Kichik kurs", icon: BookOpen, words: "kichik kurs bob" },
];

/** Put a block at a place of a point; bo'lak / mavzu / kichik kurs go after the current one. */
export function insertBlock(store: DocStore, id: string, pointId: string, after: Place) {
  if (id === "text") return store.addText(pointId, after);
  const point = store.locate("point", pointId);
  if (!point) return;
  if (id === "point") return focusTitle(store.addNode("point", point.parentId, pointId));
  const stage = store.locate("stage", point.parentId)!;
  if (id === "stage") return focusTitle(store.addNode("stage", stage.parentId, point.parentId));
  if (id === "chapter") return focusTitle(store.addNode("chapter", store.get().doc.id, stage.parentId));
  store.setPanel({ kind: id as PanelKind, pointId, after });
}

/** A YouTube link alone on a line is a video. */
export function videoFrom(text: string): string | null {
  const id = /^\S+$/.test(text) ? parseYouTubeId(text) : null;
  return id && youTubeWatchUrl(id);
}
