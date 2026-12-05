"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Search, Plus, ArrowRight, Moon, Hash, CornerDownLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { toggleTheme } from "@/components/theme";
import { visibleSections, type NavRoles } from "./sidebar-nav";

interface Cmd {
  id: string;
  group: string;
  label: React.ReactNode;
  /** Text matched against the query. */
  text: string;
  hint?: string;
  kbd?: string;
  icon: React.ReactNode;
  run: () => void;
  /** Always shown (query-derived commands). */
  pinned?: boolean;
}

function norm(s: string) {
  return s
    .toLowerCase()
    .replace(/[ʻʼ'`‘’]/g, "")
    .normalize("NFKD");
}

function highlight(text: string, q: string): React.ReactNode {
  if (!q) return text;
  const i = norm(text).indexOf(norm(q));
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-[3px] bg-acc-soft text-acc-ink">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

/**
 * ⌘K command palette — navigation, quick actions and code jump
 * (P0001204 → masala, T0000012 → test). 180ms pop, 6px scrim blur.
 */
export function CommandPalette({
  open,
  onOpenChange,
  roles,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roles: NavRoles;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const go = (href: string) => () => {
    setQ("");
    setSel(0);
    onOpenChange(false);
    router.push(href);
  };

  const commands = useMemo<Cmd[]>(() => {
    const out: Cmd[] = [];
    const query = q.trim();
    const code = query.toUpperCase();
    if (/^P\d{3,}$/.test(code) && roles.teacher) {
      out.push({
        id: "open-p",
        group: "Kod bo'yicha",
        label: (
          <>
            Masalani ochish <span className="mono acc">{code}</span>
          </>
        ),
        text: code,
        icon: <Hash aria-hidden />,
        kbd: "↵",
        run: go(`/admin/problems/${code}`),
        pinned: true,
      });
    }
    if (/^T\d{3,}$/.test(code) && roles.teacher) {
      out.push({
        id: "open-t",
        group: "Kod bo'yicha",
        label: (
          <>
            Testni ochish <span className="mono acc">{code}</span>
          </>
        ),
        text: code,
        icon: <Hash aria-hidden />,
        run: go(`/admin/tests/${code}`),
        pinned: true,
      });
    }
    if (query && roles.teacher) {
      out.push({
        id: "search-p",
        group: "Qidirish",
        label: (
          <>
            Masalalardan qidirish: <b className="font-medium">«{query}»</b>
          </>
        ),
        text: query,
        icon: <Search aria-hidden />,
        run: go(`/admin/problems?q=${encodeURIComponent(query)}`),
        pinned: true,
      });
      out.push({
        id: "search-t",
        group: "Qidirish",
        label: (
          <>
            Testlardan qidirish: <b className="font-medium">«{query}»</b>
          </>
        ),
        text: query,
        icon: <Search aria-hidden />,
        run: go(`/admin/tests?q=${encodeURIComponent(query)}`),
        pinned: true,
      });
    }
    for (const s of visibleSections(roles)) {
      for (const it of s.items) {
        const Icon = it.icon;
        out.push({
          id: it.href,
          group: "Sahifalar",
          label: highlight(it.label, query),
          text: `${it.label} ${s.label ?? ""}`,
          hint: s.label,
          kbd: it.goKey ? `G ${it.goKey}` : undefined,
          icon: <Icon aria-hidden />,
          run: go(it.href),
        });
      }
    }
    if (roles.teacher) {
      out.push(
        {
          id: "new-problem",
          group: "Amallar",
          label: highlight("Yangi masala yozish", query),
          text: "Yangi masala yozish yaratish",
          kbd: "C",
          icon: <Plus aria-hidden />,
          run: go("/admin/problems/new"),
        },
        {
          id: "import-zip",
          group: "Amallar",
          label: highlight("Masalalarni ZIP orqali import qilish", query),
          text: "Masalalarni ZIP orqali import qilish",
          icon: <ArrowRight aria-hidden />,
          run: go("/admin/problems/new#import"),
        },
        {
          id: "new-test",
          group: "Amallar",
          label: highlight("Yangi test yaratish", query),
          text: "Yangi test yaratish",
          icon: <Plus aria-hidden />,
          run: go("/admin/tests/new"),
        }
      );
    }
    out.push({
      id: "theme",
      group: "Amallar",
      label: highlight("Mavzu: qorong'i / kunduzgi", query),
      text: "Mavzu qorongi kunduzgi yorug rejim theme",
      kbd: "⇧⌘L",
      icon: <Moon aria-hidden />,
      run: () => {
        toggleTheme();
        onOpenChange(false);
      },
    });
    const nq = norm(query);
    return out.filter((c) => c.pinned || !nq || norm(c.text).includes(nq));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, roles.admin, roles.teacher]);

  const setOpen = (o: boolean) => {
    if (!o) {
      setQ("");
      setSel(0);
    }
    onOpenChange(o);
  };

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${sel}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(s + 1, commands.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(s - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      commands[sel]?.run();
    }
  }

  let lastGroup = "";

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-[var(--g-scrim)] backdrop-blur-[6px] transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <DialogPrimitive.Popup
          aria-label="Buyruqlar paneli"
          className="pane fixed inset-x-3 top-[max(12px,env(safe-area-inset-top))] z-50 mx-auto flex max-h-[min(640px,calc(100dvh-24px))] max-w-[640px] flex-col overflow-hidden outline-none transition-[opacity,transform] duration-[180ms] ease-[cubic-bezier(.16,1,.3,1)] data-[ending-style]:-translate-y-1 data-[ending-style]:scale-[.97] data-[ending-style]:opacity-0 data-[starting-style]:-translate-y-1 data-[starting-style]:scale-[.97] data-[starting-style]:opacity-0 sm:top-[12vh]"
        >
          <DialogPrimitive.Title className="sr-only">Buyruqlar paneli</DialogPrimitive.Title>
          <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-line px-4">
            <Search className="size-4 shrink-0 text-ink3" aria-hidden />
            <input
              autoFocus
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setSel(0);
              }}
              onKeyDown={onKeyDown}
              placeholder="Buyruq, sahifa yoki kod (P0001204)…"
              aria-label="Buyruq yoki qidiruv"
              role="combobox"
              aria-expanded="true"
              aria-controls="cmdk-list"
              aria-activedescendant={commands[sel] ? `cmdk-${commands[sel].id}` : undefined}
              className="h-full min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink3"
            />
            <DialogPrimitive.Close className="kbd cursor-pointer" aria-label="Yopish">
              Esc
            </DialogPrimitive.Close>
          </div>

          <div
            ref={listRef}
            id="cmdk-list"
            role="listbox"
            aria-label="Natijalar"
            className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain p-2"
          >
            {commands.length === 0 ? (
              <div className="flex flex-col items-center gap-1.5 px-4 py-8 text-center">
                <p className="math text-[26px] text-ink3">∅</p>
                <p className="text-[13.5px] font-medium">«{q}» bo&apos;yicha hech narsa yo&apos;q</p>
                <p className="subtle text-[12.5px]">
                  Kod bilan qidiring: <span className="mono">P0001204</span>
                </p>
              </div>
            ) : (
              commands.map((c, i) => {
                const head = c.group !== lastGroup;
                lastGroup = c.group;
                return (
                  <div key={c.id} className="contents">
                    {head && <p className="cap px-2.5 pt-3 pb-1 first:pt-1.5">{c.group}</p>}
                    <button
                      type="button"
                      id={`cmdk-${c.id}`}
                      role="option"
                      aria-selected={i === sel}
                      data-idx={i}
                      onMouseMove={() => setSel(i)}
                      onClick={c.run}
                      className={cn(
                        "flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13.5px] text-ink sm:min-h-10",
                        i === sel && "bg-s3 shadow-[inset_0_0_0_1px_var(--g-line2)]"
                      )}
                    >
                      <span className="flex size-4 shrink-0 items-center justify-center text-ink3 [&_svg]:size-4">
                        {c.icon}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{c.label}</span>
                      {c.hint && <span className="subtle hidden text-xs sm:inline">{c.hint}</span>}
                      {c.kbd && <span className="kbd hidden sm:inline-flex">{c.kbd}</span>}
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="subtle hidden shrink-0 items-center gap-4 border-t border-line bg-s2 px-4 py-2.5 text-xs sm:flex">
            <span>
              <span className="kbd">↑</span> <span className="kbd">↓</span> tanlash
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="kbd">
                <CornerDownLeft className="size-3" aria-hidden />
              </span>{" "}
              ochish
            </span>
            <span className="ml-auto">
              <span className="kbd">?</span> yorliqlar
            </span>
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
