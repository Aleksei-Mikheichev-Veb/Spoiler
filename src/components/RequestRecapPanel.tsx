"use client";

import { useState } from "react";
import { createLocalStore } from "@/lib/local-store";
import { useProgress, type TitleInfo } from "@/lib/progress";

// Запоминаем в браузере, по каким сериалам пользователь уже просил пересказ,
// чтобы не отправлять дубли и показывать статус после перезагрузки страницы
const requestedStore = createLocalStore<number[]>(
  "spoiler:recap-requests",
  [],
);

// Блок для сериалов без пересказа: кнопка «Попросить пересказ» отправляет
// запрос в Telegram владельцу для сбора спроса
export function RequestRecapPanel({
  title,
  seasonsCount,
}: {
  title: TitleInfo;
  seasonsCount: number;
}) {
  const requestedIds = requestedStore.use();
  const progress = useProgress(title.id);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requested = requestedIds.includes(title.id);

  async function requestRecap() {
    setSending(true);
    setError(null);
    const mark =
      progress?.season && progress?.episode
        ? progress.watched
          ? `S${progress.season}E${progress.episode} (досмотрел)`
          : `S${progress.season}E${progress.episode} (остановился)`
        : undefined;

    try {
      const res = await fetch("/api/recap-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          titleId: title.id,
          name: title.name,
          year: title.year,
          seasonsCount: seasonsCount > 0 ? seasonsCount : undefined,
          mark,
          page: window.location.href,
        }),
      });
      if (res.ok) {
        const current = requestedStore.get();
        if (!current.includes(title.id)) {
          requestedStore.set([...current, title.id]);
        }
      } else {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "Не получилось отправить, попробуйте позже");
      }
    } catch {
      setError("Нет связи с сервером, попробуйте позже");
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
      <h2 className="text-xl font-bold">Что было раньше</h2>
      {requested ? (
        <p className="text-sm leading-relaxed text-white/70">
          <span className="font-semibold text-amber-400">
            Запрос отправлен.
          </span>{" "}
          Спасибо! Мы учтём «{title.name}» при пополнении базы пересказов.
        </p>
      ) : (
        <>
          <p className="text-sm leading-relaxed text-white/60">
            Пересказа для этого сериала пока нет. Нажмите кнопку — мы увидим
            интерес и добавим его в очередь.
          </p>
          {error && <p className="text-sm text-red-400">{error}</p>}
          <button
            type="button"
            onClick={() => void requestRecap()}
            disabled={sending}
            className="self-start rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-300 disabled:opacity-60"
          >
            {sending ? "Отправляем…" : "Попросить пересказ"}
          </button>
        </>
      )}
    </section>
  );
}
