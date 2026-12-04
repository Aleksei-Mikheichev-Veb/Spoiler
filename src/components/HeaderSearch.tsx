"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SafeImage } from "@/components/SafeImage";
import { SearchForm } from "@/components/SearchForm";
import { useHydrated } from "@/lib/my-items";
import {
  clearRecentTitles,
  removeRecentTitle,
  useRecentTitles,
} from "@/lib/recent-titles";

const DEFAULT_VISIBLE = 5;

// Поиск в шапке — на компьютере. На странице поиска не нужен: там свой.
// На телефоне поиск во вкладке нижней панели.
// При фокусе на пустом поле показывает выпадающий список недавно открытых карточек.
export function HeaderSearch() {
  const pathname = usePathname();
  const items = useRecentTitles();
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [hasText, setHasText] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setExpanded(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        setExpanded(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (pathname === "/search" || pathname === "/login") return null;

  const showDropdown = open && !hasText && hydrated && items.length > 0;
  const visible = expanded ? items : items.slice(0, DEFAULT_VISIBLE);
  const hiddenCount = items.length - DEFAULT_VISIBLE;

  return (
    <div
      ref={boxRef}
      className="relative hidden w-full max-w-xs sm:block"
      onFocus={() => setOpen(true)}
      onInput={(event) => {
        const target = event.target as HTMLInputElement;
        if (target.name === "q") setHasText(target.value.trim().length > 0);
      }}
    >
      <SearchForm compact />

      {showDropdown && (
        <div className="absolute right-0 top-full z-50 mt-2 flex w-80 flex-col gap-2.5 rounded-2xl border border-white/15 bg-[#17171f] p-3 shadow-2xl">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-white/60">
              Недавно открывали
            </span>
            <button
              type="button"
              onClick={() => {
                clearRecentTitles();
                setOpen(false);
                setExpanded(false);
              }}
              className="text-xs text-white/40 underline-offset-4 hover:text-white/75 hover:underline"
            >
              Очистить
            </button>
          </div>

          <ul className="flex max-h-96 flex-col gap-1.5 overflow-y-auto pr-0.5">
            {visible.map((item) => (
              <li
                key={item.id}
                className="flex min-w-0 items-center gap-2.5 rounded-xl border border-white/10 p-1.5 transition hover:border-amber-400/50 hover:bg-white/5"
              >
                <Link
                  href={`/title/${item.id}`}
                  prefetch={false}
                  onClick={() => {
                    setOpen(false);
                    setExpanded(false);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2.5"
                >
                  <div className="relative h-12 w-8 shrink-0 overflow-hidden rounded bg-white/5">
                    <SafeImage
                      src={item.posterUrl}
                      sizes="32px"
                      className="object-cover"
                    />
                  </div>
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-sm font-semibold">
                      {item.name}
                      {item.year ? (
                        <span className="font-normal text-white/40">
                          {" "}
                          ({item.year})
                        </span>
                      ) : null}
                    </span>
                    <span className="text-[11px] uppercase tracking-wide text-white/40">
                      {item.isSeries ? "сериал" : "фильм"}
                    </span>
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={() => removeRecentTitle(item.id)}
                  aria-label={`Убрать «${item.name}» из недавних`}
                  className="shrink-0 rounded-md px-1.5 py-1 text-xs text-white/30 transition hover:text-white/75"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>

          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              className="w-full rounded-xl border border-white/15 py-1.5 text-xs text-white/70 transition hover:border-amber-400/60 hover:text-white"
            >
              {expanded ? "Свернуть" : `Показать ещё ${hiddenCount}`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
