"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LoadScreen, useTgJson } from "./tg-load";
import { Home, type Me } from "./home";
import { StudentRequests } from "./student-requests";
import { ScreenSkeleton } from "./tg-ui";

const START_SEEN_KEY = "tg:start-seen";

/** True once per launch link: returning to this screen must not reopen it. */
function takeStart(path: string): boolean {
  try {
    if (sessionStorage.getItem(START_SEEN_KEY) === path) return false;
    sessionStorage.setItem(START_SEEN_KEY, path);
  } catch {
    // Storage unavailable: `opened` below still guards this mount.
  }
  return true;
}

export default function TelegramHome() {
  const router = useRouter();
  const { state, reload } = useTgJson<Me>("/api/tg/me");
  const me = state.kind === "ok" ? state.data : null;
  const waiting = !!me?.requests.length;

  // Opened from a course / mentor link: go there, with this screen behind it.
  const startPath = !waiting ? (me?.startPath ?? null) : null;
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    if (!startPath || settled === startPath) return;
    if (takeStart(startPath)) router.push(startPath);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- storage is only readable here
    else setSettled(startPath);
  }, [startPath, settled, router]);

  if (!me) return <LoadScreen state={state} reload={reload} />;
  if (waiting) return <StudentRequests requests={me.requests} onDone={reload} />;
  if (startPath && settled !== startPath) return <ScreenSkeleton />;
  return <Home me={me} />;
}
