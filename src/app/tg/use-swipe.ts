"use client";

import { useRef } from "react";

/** Elements whose own horizontal gestures must not turn into page swipes. */
const OWN_GESTURES = "input, textarea, select, iframe, [data-no-swipe], .katex-display, pre, table";

const MIN_DISTANCE = 60;

/** Does the touch start inside something that scrolls sideways (wide formula, table)? */
function insideHorizontalScroller(target: Element | null, stop: Element): boolean {
  for (let el = target; el && el !== stop; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1) {
      const overflow = getComputedStyle(el).overflowX;
      if (overflow === "auto" || overflow === "scroll") return true;
    }
  }
  return false;
}

/**
 * Horizontal swipe between steps (roadmap 6.1.3): left → `onNext`,
 * right → `onPrev`. Only clearly horizontal, one-finger swipes count, and
 * not ones that start on a field, a video or wide content that scrolls.
 * Spread the returned handlers on the swipeable element.
 */
export function useSwipe(onPrev: (() => void) | null, onNext: (() => void) | null) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart(e: React.TouchEvent) {
      const t = e.touches[0];
      const target = e.target as Element | null;
      start.current =
        e.touches.length === 1 &&
        t &&
        !target?.closest(OWN_GESTURES) &&
        !insideHorizontalScroller(target, e.currentTarget)
          ? { x: t.clientX, y: t.clientY }
          : null;
    },
    onTouchEnd(e: React.TouchEvent) {
      const s = start.current;
      start.current = null;
      const t = e.changedTouches[0];
      if (!s || !t) return;
      const dx = t.clientX - s.x;
      const dy = t.clientY - s.y;
      if (Math.abs(dx) < MIN_DISTANCE || Math.abs(dx) < 2 * Math.abs(dy)) return;
      if (dx < 0) onNext?.();
      else onPrev?.();
    },
  };
}
