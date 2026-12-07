"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Clock } from "lucide-react";
import { AuthTitle } from "../login/auth-shell";
import { checkPasswordTokenAction } from "./actions";
import { SetPasswordForm } from "./set-password-form";

type State =
  | { kind: "checking" }
  | { kind: "invalid" }
  | { kind: "ok"; token: string; fullName: string; email: string };

/** The token from `#token=…` (or a legacy `?token=…` link). */
function readToken(): string {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(window.location.search);
  return hash.get("token") ?? query.get("token") ?? "";
}

/**
 * Reads the one-time token on the client — the fragment never reaches a
 * server — then wipes it from the address bar and history before asking
 * the server who it belongs to.
 */
export function SetPasswordGate() {
  const [state, setState] = useState<State>({ kind: "checking" });

  useEffect(() => {
    const token = readToken();
    if (window.location.hash || window.location.search) {
      window.history.replaceState(null, "", window.location.pathname);
    }
    let live = true;
    (token ? checkPasswordTokenAction(token) : Promise.resolve(null))
      .then((valid) => {
        if (!live) return;
        setState(valid ? { kind: "ok", token, ...valid } : { kind: "invalid" });
      })
      .catch(() => live && setState({ kind: "invalid" }));
    return () => {
      live = false;
    };
  }, []);

  if (state.kind === "checking") {
    return (
      <div className="flex flex-col gap-3" aria-busy>
        <span className="skel h-8 w-48" />
        <span className="skel h-4 w-64" />
        <span className="skel mt-4 h-11 w-full" />
        <span className="skel h-11 w-full" />
      </div>
    );
  }
  if (state.kind === "ok") {
    return (
      <div className="rise flex flex-col gap-6">
        <AuthTitle title="Parol o'rnatish">
          <span className="text-ink">{state.fullName}</span>
          <span className="subtle"> · </span>
          <span className="mono text-[13px] break-all">{state.email}</span>
        </AuthTitle>
        <SetPasswordForm token={state.token} />
      </div>
    );
  }
  return (
    <div className="rise flex flex-col items-start gap-4">
      <span className="flex size-10 items-center justify-center rounded-[10px] bg-warn-soft text-warn">
        <Clock className="size-5" aria-hidden />
      </span>
      <AuthTitle title="Havola yaroqsiz yoki muddati o'tgan">
        Parol havolasi bir marta va 24 soat ishlaydi. Administratordan yangisini so&apos;rang.
      </AuthTitle>
      <Link href="/login" className="btn lg mt-2 w-full sm:w-auto">
        Kirish sahifasiga
      </Link>
    </div>
  );
}
