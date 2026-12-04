"use client";

import Link from "next/link";
import { useState } from "react";
import { SafeImage } from "@/components/SafeImage";
import { useHydrated } from "@/lib/my-items";
import {
  clearRecentTitles,
  removeRecentTitle,
  useRecentTitles,
} from "@/lib/recent-titles";

const DEFAULT_VISIBLE = 5;

// Карточки недавно открытых фильмов и сериалов, когда вкладка «Поиск» пуста:
// по умолчанию 5 штук, кнопкой раскрываются все (до 20).
export function SearchHistory({ query }: { query: string }) {
  const items = useRecentTitles();
  const hydrated = useHydrated();
  const [expanded, setExpanded] = useState(false);

  if (query || !hydrated || items.length === 0) return null;

  const visible = expanded ? items : items.slice(0, DEFAULT_VISIBLE);
  const hiddenCount = items.length - DEFAULT_VISIBLE;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-white/80">
          Недавно открывали
        </h2>
        <button
          type="button"
          onClick={() => {
            clearRecentTitles();
            setExpanded(false);
          }}
          className="text-xs text-white/40 underline-offset-4 hover:text-white/75 hover:underline"
        >
          Очистить
        </button>
      </div>

      <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {visible.map((item) => (
          <li
            key={item.id}
            className="flex min-w-0 items-center gap-3 rounded-xl border border-white/10 p-2.5 transition hover:border-amber-400/50 hover:bg-white/5"
          >
            <Link
              href={`/title/${item.id}`}
              prefetch={false}
              className="flex min-w-0 flex-1 items-center gap-3"
            >
              <div className="relative h-16 w-11 shrink-0 overflow-hidden rounded-md bg-white/5">
                <SafeImage
                  src={item.posterUrl}
                  sizes="44px"
                  className="object-cover"
                />
              </div>
              <div className="flex min-w-0 flex-col">
                <span className="truncate font-semibold">
                  {item.name}
                  {item.year ? (
                    <span className="font-normal text-white/40">
                      {" "}
                      ({item.year})
                    </span>
                  ) : null}
                </span>
                <span className="text-xs uppercase tracking-wide text-white/40">
                  {item.isSeries ? "сериал" : "фильм"}
                </span>
              </div>
            </Link>
            <button
              type="button"
              onClick={() => removeRecentTitle(item.id)}
              aria-label={`Убрать «${item.name}» из недавних`}
              className="shrink-0 rounded-md px-2 py-1 text-white/30 transition hover:text-white/75"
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
          className="self-start rounded-xl border border-white/15 px-4 py-2 text-sm text-white/70 transition hover:border-amber-400/60 hover:text-white"
        >
          {expanded ? "Свернуть" : `Показать ещё ${hiddenCount}`}
        </button>
      )}
    </section>
  );
}
