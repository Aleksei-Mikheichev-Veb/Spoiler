"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { SafeImage } from "@/components/SafeImage";
import { airedEpisodes, findUpcoming } from "@/lib/episodes";
import {
  setRating,
  useLibrary,
  useLibraryEntry,
  type LibraryEntry,
} from "@/lib/library";
import { createLocalStore } from "@/lib/local-store";
import type { Season } from "@/lib/poiskkino";
import { useProgress, type TitleInfo } from "@/lib/progress";

const SCORES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
type Variant = 1 | 2 | 3;

// Временный переключатель 3 вариантов оформления оценки — уберём после выбора
const variantStore = createLocalStore<Variant>("spoiler:rating-variant", 1);

// Цвет оценки как на Кинопоиске: плохо — красный, средне — серый, хорошо — зелёный
export function ratingColor(rating: number): string {
  if (rating >= 7) return "text-[#3bc43b]";
  if (rating >= 5) return "text-white/70";
  return "text-[#ff3b30]";
}

function getSameRated(
  library: Record<string, LibraryEntry>,
  title: TitleInfo,
  score: number | undefined,
  sameKindOnly = false,
): LibraryEntry[] {
  if (score === undefined) return [];
  return Object.values(library)
    .filter(
      (item) =>
        item.id !== title.id &&
        item.rating === score &&
        (!sameKindOnly || item.isSeries === title.isSeries),
    )
    .sort((a, b) => {
      const sameKindA = a.isSeries === title.isSeries ? 0 : 1;
      const sameKindB = b.isSeries === title.isSeries ? 0 : 1;
      if (sameKindA !== sameKindB) return sameKindA - sameKindB;
      return b.updatedAt - a.updatedAt;
    });
}

// «Ваша оценка» на карточке фильма или сериала
export function RatingControl({
  title,
  summary,
  seasons = [],
  now = 0,
}: {
  title: TitleInfo;
  summary: string;
  seasons?: Season[];
  now?: number;
}) {
  const library = useLibrary();
  const entry = useLibraryEntry(title.id);
  const progress = useProgress(title.id);
  const rating = entry?.rating;
  const variant = variantStore.use();
  const [hovered, setHovered] = useState<number | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  // Сериал считается завершённым для автоперевода в «Просмотрено» только
  // если досмотрена последняя вышедшая серия и продолжение не анонсировано
  const aired = title.isSeries ? airedEpisodes(seasons, now) : [];
  const lastAired = aired.at(-1);
  const hasUpcoming = lastAired
    ? Boolean(findUpcoming(seasons, now, lastAired))
    : seasons.length > 0;
  const isFinishedSeries = Boolean(
    title.isSeries &&
      lastAired &&
      progress?.watched &&
      progress.season === lastAired[0] &&
      progress.episode === lastAired[1] &&
      !hasUpcoming,
  );
  const applyRating = (value: number | undefined) =>
    setRating(title, summary, value, { isFinished: isFinishedSeries });

  const shown = hovered ?? rating;
  const sameRated = getSameRated(library, title, shown);

  return (
    <div className="flex flex-col gap-2">
      {/* Временный переключатель 3 вариантов для сравнения */}
      <div className="flex flex-wrap items-center gap-1 text-xs">
        <span className="mr-1 text-white/35">Вариант оценки:</span>
        {(
          [
            [1, "1 · Шторка"],
            [2, "2 · Кнопки + окно"],
            [3, "3 · Лента"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => variantStore.set(id)}
            className={`rounded-md px-2 py-0.5 transition ${
              variant === id
                ? "bg-white/20 font-semibold text-white"
                : "text-white/40 hover:text-white/75"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {variant === 1 ? (
        /* Вариант 1: компактная кнопка → шторка/модалка как в приложении Кинопоиска */
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold transition hover:border-amber-400/60"
          >
            {rating ? (
              <>
                <span className="text-white/60">Ваша оценка</span>
                <span className={`text-base font-bold ${ratingColor(rating)}`}>
                  ★ {rating}
                </span>
                <span className="text-xs font-normal text-white/40">
                  изменить
                </span>
              </>
            ) : (
              <span className="text-amber-300">★ Оценить</span>
            )}
          </button>
          {rating && (
            <button
              type="button"
              onClick={() => applyRating(undefined)}
              className="text-xs text-white/40 underline-offset-4 hover:text-white/70 hover:underline"
            >
              убрать
            </button>
          )}
          {modalOpen && (
            <RatingModal
              title={title}
              currentRating={rating}
              library={library}
              mode="pick"
              onSave={(value) => {
                applyRating(value);
                setModalOpen(false);
              }}
              onClose={() => setModalOpen(false)}
            />
          )}
        </div>
      ) : (
        /* Варианты 2 и 3: быстрые кнопки 1–10 прямо на странице */
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline gap-2 text-sm">
            <span className="text-white/50">Ваша оценка:</span>
            {rating ? (
              <>
                <span className={`text-lg font-bold ${ratingColor(rating)}`}>
                  {rating}
                </span>
                <button
                  type="button"
                  onClick={() => applyRating(undefined)}
                  className="text-xs text-white/40 underline-offset-4 hover:text-white/70 hover:underline"
                >
                  убрать
                </button>
              </>
            ) : (
              <span className="text-white/40">ещё не оценено</span>
            )}
          </div>
          <div
            role="radiogroup"
            aria-label="Ваша оценка от 1 до 10"
            className="flex flex-wrap gap-1"
            onMouseLeave={() => setHovered(null)}
          >
            {SCORES.map((score) => {
              const active = shown !== undefined && score <= shown;
              return (
                <button
                  key={score}
                  type="button"
                  role="radio"
                  aria-checked={rating === score}
                  aria-label={`Оценка ${score}`}
                  onMouseEnter={() => setHovered(score)}
                  onFocus={() => setHovered(score)}
                  onBlur={() => setHovered(null)}
                  onClick={() =>
                    applyRating(rating === score ? undefined : score)
                  }
                  className={`h-8 w-8 rounded-lg text-sm font-semibold transition ${
                    active
                      ? "bg-amber-400 text-black"
                      : "border border-white/15 text-white/50 hover:text-white"
                  }`}
                >
                  {score}
                </button>
              );
            })}
          </div>

          {variant === 2 && shown !== undefined && (
            /* Вариант 2: превью мини-постеров + кнопка открыть полный список */
            <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
              {sameRated.length > 0 ? (
                <>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-white/55">
                      На{" "}
                      <span className={`font-bold ${ratingColor(shown)}`}>
                        ★ {shown}
                      </span>{" "}
                      у вас также ({sameRated.length}):
                    </span>
                    <button
                      type="button"
                      onClick={() => setModalOpen(true)}
                      className="shrink-0 font-semibold text-amber-400 hover:text-amber-300"
                    >
                      Весь список →
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {sameRated.slice(0, 4).map((item) => (
                      <Link
                        key={item.id}
                        href={`/title/${item.id}`}
                        prefetch={false}
                        className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 pr-2.5 transition hover:border-amber-400/50"
                      >
                        <div className="relative h-10 w-7 shrink-0 overflow-hidden rounded-l-lg bg-white/10">
                          <SafeImage
                            src={item.posterUrl}
                            sizes="28px"
                            className="object-cover"
                          />
                        </div>
                        <span className="max-w-32 truncate text-xs text-white/85">
                          {item.name}
                        </span>
                      </Link>
                    ))}
                  </div>
                </>
              ) : (
                <p className="text-xs text-white/45">
                  Других фильмов и сериалов с оценкой{" "}
                  <span className={`font-bold ${ratingColor(shown)}`}>
                    ★ {shown}
                  </span>{" "}
                  пока нет
                </p>
              )}
              {modalOpen && (
                <RatingModal
                  title={title}
                  currentRating={shown}
                  library={library}
                  mode="browse"
                  onSave={(value) => {
                    applyRating(value);
                    setModalOpen(false);
                  }}
                  onClose={() => setModalOpen(false)}
                />
              )}
            </div>
          )}

          {variant === 3 && shown !== undefined && (
            /* Вариант 3: горизонтальная лента всех постеров с этой оценкой */
            <div className="flex flex-col gap-1.5">
              {sameRated.length > 0 ? (
                <>
                  <span className="text-xs text-white/50">
                    На{" "}
                    <span className={`font-bold ${ratingColor(shown)}`}>
                      ★ {shown}
                    </span>{" "}
                    у вас также ({sameRated.length}):
                  </span>
                  <ul className="flex snap-x gap-2 overflow-x-auto pb-1.5">
                    {sameRated.map((item) => (
                      <li
                        key={item.id}
                        className="w-20 shrink-0 snap-start"
                      >
                        <Link
                          href={`/title/${item.id}`}
                          prefetch={false}
                          className="group flex flex-col gap-1"
                        >
                          <div className="relative aspect-[2/3] overflow-hidden rounded-lg bg-white/10">
                            <SafeImage
                              src={item.posterUrl}
                              sizes="80px"
                              className="object-cover transition group-hover:scale-105"
                            />
                          </div>
                          <span className="line-clamp-2 text-[11px] leading-tight text-white/75 group-hover:text-amber-300">
                            {item.name}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="text-xs text-white/45">
                  Других фильмов и сериалов с оценкой{" "}
                  <span className={`font-bold ${ratingColor(shown)}`}>
                    ★ {shown}
                  </span>{" "}
                  пока нет
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Модалка/шторка оценки со списком всех ваших тайтлов с выбранным баллом
function RatingModal({
  title,
  currentRating,
  library,
  mode,
  onSave,
  onClose,
}: {
  title: TitleInfo;
  currentRating: number | undefined;
  library: Record<string, LibraryEntry>;
  mode: "pick" | "browse";
  onSave: (value: number | undefined) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<number>(currentRating ?? 8);
  const [onlySameKind, setOnlySameKind] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const list = getSameRated(library, title, draft, onlySameKind);
  const kindLabel = title.isSeries ? "Только сериалы" : "Только фильмы";

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex animate-fade-in items-end justify-center bg-black/70 sm:items-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Оценка и сравнение с вашими списками"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-lg animate-sheet-up flex-col gap-4 rounded-t-2xl border border-white/15 bg-[#17171f] p-5 sm:animate-pop-in sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold">
              {mode === "pick" ? "Оценить" : `Ваши оценки`}
            </h3>
            <p className="text-sm text-white/50">{title.name}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="rounded-md px-2 py-1 text-white/40 hover:text-white"
          >
            ✕
          </button>
        </div>

        {/* Крупный выбор балла 1–10 */}
        <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
          {SCORES.map((score) => {
            const active = score === draft;
            return (
              <button
                key={score}
                type="button"
                onClick={() => setDraft(score)}
                className={`h-10 rounded-xl text-sm font-bold transition ${
                  active
                    ? "bg-amber-400 text-black"
                    : "border border-white/15 text-white/70 hover:border-white/40 hover:text-white"
                }`}
              >
                {score}
              </button>
            );
          })}
        </div>

        {/* Фильтр: все или только того же типа */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-white/60">
            На{" "}
            <span className={`font-bold ${ratingColor(draft)}`}>★ {draft}</span>{" "}
            у вас оценено ({list.length}):
          </span>
          <button
            type="button"
            onClick={() => setOnlySameKind(!onlySameKind)}
            className={`rounded-full px-2.5 py-1 transition ${
              onlySameKind
                ? "bg-white/20 text-white"
                : "border border-white/15 text-white/55 hover:text-white"
            }`}
          >
            {onlySameKind ? kindLabel : "Фильмы и сериалы"}
          </button>
        </div>

        {/* Прокручиваемый список всех тайтлов с этой оценкой */}
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {list.length > 0 ? (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {list.map((item) => (
                <li key={item.id}>
                  <Link
                    href={`/title/${item.id}`}
                    prefetch={false}
                    onClick={onClose}
                    className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] p-2 transition hover:border-amber-400/50"
                  >
                    <div className="relative h-14 w-10 shrink-0 overflow-hidden rounded-md bg-white/10">
                      <SafeImage
                        src={item.posterUrl}
                        sizes="40px"
                        className="object-cover"
                      />
                    </div>
                    <div className="flex min-w-0 flex-col">
                      <span className="line-clamp-2 text-sm font-semibold leading-snug text-white/90">
                        {item.name}
                      </span>
                      <span className="text-xs text-white/45">
                        {item.isSeries ? "Сериал" : "Фильм"}
                        {item.year ? ` · ${item.year}` : ""}
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-white/45">
              С оценкой ★ {draft} пока нет других фильмов и сериалов.
            </p>
          )}
        </div>

        {/* Действия */}
        <div className="flex gap-2 border-t border-white/10 pt-3">
          {currentRating !== undefined && (
            <button
              type="button"
              onClick={() => onSave(undefined)}
              className="rounded-xl border border-white/15 px-4 py-3 text-sm text-white/70 transition hover:border-red-400/60 hover:text-red-300"
            >
              Убрать
            </button>
          )}
          <button
            type="button"
            onClick={() => onSave(draft)}
            className="flex-1 rounded-xl bg-amber-400 py-3 text-sm font-semibold text-black transition hover:bg-amber-300"
          >
            Поставить ★ {draft}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
