"use client";

// Разделы «Сериалы» и «Фильмы»: мои списки одного типа
// с переключателем «Смотрю · Буду смотреть · Просмотрено · Бросил»
import Link from "next/link";
import { useState } from "react";
import {
  Card,
  CompanyFilter,
  EmptyNote,
  lengthOnly,
  QueueList,
  Section,
  SubTabs,
} from "@/components/ListParts";
import { ratingColor } from "@/components/RatingControl";
import { pauseWatching, setStatus, STATUS_LABELS } from "@/lib/library";
import { createLocalStore } from "@/lib/local-store";
import {
  splitWatching,
  useCompanyFilter,
  useHydrated,
  useItems,
  useUpdates,
  type Item,
} from "@/lib/my-items";
import { describeProgress } from "@/lib/progress";

type Kind = "series" | "movies";
type ListId = "watching" | "paused" | "want" | "done" | "dropped";

// Открытый список запоминаем — при возврате в раздел он останется
const tabStores: Record<Kind, ReturnType<typeof createLocalStore<ListId>>> = {
  series: createLocalStore<ListId>("spoiler:series-tab", "watching"),
  movies: createLocalStore<ListId>("spoiler:movies-tab", "want"),
};

const byOrder = (a: Item, b: Item) => a.order - b.order;
// Просмотренное — сначала с высокой оценкой, без оценки — в конце
const byRating = (a: Item, b: Item) => (b.rating ?? 0) - (a.rating ?? 0);

export function MyList({ kind }: { kind: Kind }) {
  const isSeries = kind === "series";
  const all = useItems().filter((item) => item.isSeries === isSeries);
  const updates = useUpdates(all);
  const items = useCompanyFilter(all);
  const hydrated = useHydrated();
  const stored = tabStores[kind].use();
  // Фильтр по конкретной оценке (1..10): показывает все фильмы/сериалы с этим баллом
  const [selectedRating, setSelectedRating] = useState<number | null>(null);

  const watching = items.filter((item) => item.status === "watching");
  // «Отложено»: начатые на паузе (включая старые записи из «want» с меткой)
  const paused = items
    .filter(
      (item) =>
        item.status === "paused" ||
        (item.status === "want" && Boolean(item.progress)),
    )
    .sort((a, b) => (b.progress?.updatedAt ?? 0) - (a.progress?.updatedAt ?? 0));
  // «Хочу посмотреть»: только то, что ещё не начинали
  const queue = items
    .filter((item) => item.status === "want" && !item.progress)
    .sort(byOrder);
  const done = items.filter((item) => item.status === "done").sort(byRating);
  const dropped = items.filter((item) => item.status === "dropped");
  const { fresh, continuing, waiting } = splitWatching(items, updates);

  // Оценки, которые реально есть у пользователя в этом разделе (от 10 к 1)
  const ratingCounts = new Map<number, number>();
  for (const item of items) {
    if (item.rating) {
      ratingCounts.set(item.rating, (ratingCounts.get(item.rating) ?? 0) + 1);
    }
  }
  const availableRatings = [...ratingCounts.entries()].sort((a, b) => b[0] - a[0]);
  const bySelectedRating =
    selectedRating !== null
      ? items
          .filter((item) => item.rating === selectedRating)
          .sort((a, b) => a.name.localeCompare(b.name, "ru"))
      : [];

  // У фильмов «Начатые», «Отложено» и «Бросил» бывают редко — показываем их,
  // только когда там что-то есть
  const tabs: { id: ListId; label: string; count: number }[] = isSeries
    ? [
        { id: "watching", label: "Смотрю", count: watching.length },
        { id: "paused", label: "Отложено", count: paused.length },
        { id: "want", label: "Хочу посмотреть", count: queue.length },
        { id: "done", label: "Просмотрено", count: done.length },
        { id: "dropped", label: "Бросил", count: dropped.length },
      ]
    : [
        { id: "want", label: "Хочу посмотреть", count: queue.length },
        { id: "done", label: "Просмотрено", count: done.length },
        ...(watching.length
          ? [{ id: "watching" as const, label: "Начатые", count: watching.length }]
          : []),
        ...(paused.length
          ? [{ id: "paused" as const, label: "Отложено", count: paused.length }]
          : []),
        ...(dropped.length
          ? [{ id: "dropped" as const, label: "Бросил", count: dropped.length }]
          : []),
      ];
  const tab = tabs.some((item) => item.id === stored) ? stored : tabs[0].id;

  const pauseButton = (item: Item) => (
    // Начал, но сейчас на паузе — перенести в «Отложено», метка сохранится
    <button
      type="button"
      onClick={() => pauseWatching(item, item.summary)}
      title="Перенести в «Отложено» — метка сохранится"
      className="shrink-0 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs text-white/60 transition hover:border-amber-400/60 hover:text-white"
    >
      Отложить
    </button>
  );

  const resumeButton = (item: Item) => (
    <button
      type="button"
      onClick={() => setStatus(item.id, "watching")}
      title="Вернуть в «Смотрю»"
      className="shrink-0 rounded-lg border border-amber-400/50 px-2.5 py-1.5 text-xs text-amber-300 transition hover:bg-amber-400/10"
    >
      Смотреть
    </button>
  );

  const what = isSeries ? "сериал" : "фильм";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold sm:text-3xl">
          {isSeries ? "Мои сериалы" : "Мои фильмы"}
        </h1>
        <CompanyFilter />
        {hydrated && availableRatings.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-white/40">Оценка:</span>
            <button
              type="button"
              aria-pressed={selectedRating === null}
              onClick={() => setSelectedRating(null)}
              className={`rounded-full px-3 py-1 text-xs transition ${
                selectedRating === null
                  ? "bg-amber-400 font-semibold text-black"
                  : "border border-white/15 text-white/70 hover:text-white"
              }`}
            >
              Все
            </button>
            {availableRatings.map(([score, count]) => {
              const active = selectedRating === score;
              return (
                <button
                  key={score}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedRating(active ? null : score)}
                  className={`rounded-full px-3 py-1 text-xs transition ${
                    active
                      ? "bg-amber-400 font-semibold text-black"
                      : "border border-white/15 text-white/70 hover:border-white/35 hover:text-white"
                  }`}
                >
                  <span className={active ? "" : `font-bold ${ratingColor(score)}`}>
                    ★ {score}
                  </span>{" "}
                  <span className={active ? "font-normal" : "text-white/35"}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <SubTabs
          tabs={tabs}
          value={tab}
          onChange={(id) => {
            setSelectedRating(null);
            tabStores[kind].set(id);
          }}
        />
      </div>

      {/* Пока браузер не прочитал списки, ничего не показываем —
          иначе на мгновение мелькнёт «пусто» */}
      {!hydrated ? null : selectedRating !== null ? (
        bySelectedRating.length > 0 ? (
          <Section
            title={`Оценка ★ ${selectedRating} (${bySelectedRating.length})`}
            action={
              <button
                type="button"
                onClick={() => setSelectedRating(null)}
                className="text-sm text-white/50 hover:text-white"
              >
                Сбросить
              </button>
            }
          >
            {bySelectedRating.map((item) => (
              <Card
                key={item.id}
                item={item}
                subtitle={[STATUS_LABELS[item.status], lengthOnly(item.summary)]
                  .filter(Boolean)
                  .join(" · ")}
                muted
              />
            ))}
          </Section>
        ) : (
          <EmptyNote>
            С оценкой {selectedRating} в выбранной компании пока пусто.{" "}
            <button
              type="button"
              onClick={() => setSelectedRating(null)}
              className="text-amber-400 underline-offset-4 hover:underline"
            >
              Сбросить фильтр
            </button>
          </EmptyNote>
        )
      ) : tab === "watching" ? (
        <>
          {fresh.length > 0 && (
            <Section title="Вышло новое">
              {fresh.map(({ item, text }) => (
                <Card key={item.id} item={item} subtitle={text} highlight />
              ))}
            </Section>
          )}
          {continuing.length > 0 && (
            <Section title={isSeries && fresh.length + waiting.length > 0 ? "Смотрю" : undefined}>
              {continuing.map(({ item, text }) => (
                <Card
                  key={item.id}
                  item={item}
                  subtitle={text}
                  action={pauseButton(item)}
                />
              ))}
            </Section>
          )}
          {waiting.length > 0 && (
            <Section
              title="Ждём продолжения"
              action={
                <Link
                  href="/calendar"
                  className="text-sm text-white/50 hover:text-white"
                >
                  Календарь →
                </Link>
              }
            >
              {waiting.map(({ item, text }) => (
                <Card key={item.id} item={item} subtitle={text} muted />
              ))}
            </Section>
          )}
          {watching.length === 0 && (
            <EmptyNote>
              Сейчас ничего не смотрите. Выберите {what} во вкладке «Хочу
              посмотреть» или найдите новый через поиск.
            </EmptyNote>
          )}
        </>
      ) : tab === "paused" ? (
        paused.length > 0 ? (
          <Section title="Продолжу смотреть позже">
            {paused.map((item) => (
              <Card
                key={item.id}
                item={item}
                subtitle={
                  item.progress
                    ? `Продолжить: ${describeProgress(item.progress) || "метка без времени"}`
                    : lengthOnly(item.summary)
                }
                muted={!item.progress}
                action={resumeButton(item)}
              />
            ))}
          </Section>
        ) : (
          <EmptyNote>
            Отложенных нет. Нажмите «Отложить» на любом начатом{" "}
            {isSeries ? "сериале" : "фильме"}, чтобы поставить его на паузу с
            сохранением метки.
          </EmptyNote>
        )
      ) : tab === "want" ? (
        queue.length > 0 ? (
          <QueueList
            items={queue}
            allIds={all
              .filter((item) => item.status === "want" && !item.progress)
              .sort(byOrder)
              .map((item) => item.id)}
          />
        ) : (
          <EmptyNote>
            Здесь пусто. Найдите {what} через поиск и нажмите «В мои списки».
          </EmptyNote>
        )
      ) : (
        <ItemGrid
          items={tab === "done" ? done : dropped}
          empty={
            tab === "done"
              ? "Пока ничего не отмечено как просмотренное."
              : "Брошенных нет — и хорошо."
          }
        />
      )}
    </div>
  );
}

function ItemGrid({ items, empty }: { items: Item[]; empty: string }) {
  if (items.length === 0) return <EmptyNote>{empty}</EmptyNote>;
  return (
    <Section>
      {items.map((item) => (
        <Card
          key={item.id}
          item={item}
          subtitle={lengthOnly(item.summary)}
          muted
        />
      ))}
    </Section>
  );
}
