"use client";

import { useEffect, useState } from "react";
import { airedEpisodes, episodeName, findUpcoming } from "@/lib/episodes";
import {
  addToLibrary,
  formatAudio,
  removeFromLibrary,
  setAudio,
  setStatus,
  STATUS_LABELS,
  toggleCompany,
  useCompanies,
  useLibraryEntry,
  type Status,
} from "@/lib/library";
import type { Season } from "@/lib/poiskkino";
import {
  removeProgress,
  saveProgress,
  useProgress,
  type TitleInfo,
} from "@/lib/progress";

const ALL_STATUSES: Status[] = ["want", "watching", "paused", "done", "dropped"];

// «В список» на карточке: статус и с кем смотрю
export function ListControls({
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
  const entry = useLibraryEntry(title.id);
  const progress = useProgress(title.id);
  const companies = useCompanies();
  const [confirmDone, setConfirmDone] = useState(false);
  const [editingAudio, setEditingAudio] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");

  const aired = title.isSeries ? airedEpisodes(seasons, now) : [];
  const lastAired = aired.at(-1);
  const hasUpcoming = lastAired
    ? Boolean(findUpcoming(seasons, now, lastAired))
    : false;

  if (!entry) {
    return (
      <button
        type="button"
        // Если уже есть метка — значит, уже смотрит
        onClick={() => addToLibrary(title, progress ? "watching" : "want", summary)}
        className="self-start rounded-xl border border-amber-400/60 px-4 py-2 text-sm font-semibold text-amber-300 transition hover:bg-amber-400/10"
      >
        + В мои списки
      </button>
    );
  }

  // «Отложено» показываем, если есть метка (начал смотреть) или статус уже «Отложено»
  const statuses = ALL_STATUSES.filter(
    (status) =>
      status !== "paused" || Boolean(progress) || entry.status === "paused",
  );

  function handleStatusClick(status: Status) {
    if (status === "done" && entry?.status !== "done") {
      if (title.isSeries) {
        const hasMark = Boolean(progress?.season && progress?.episode);
        const alreadyAtFinale = Boolean(
          lastAired &&
            progress?.watched &&
            progress.season === lastAired[0] &&
            progress.episode === lastAired[1],
        );
        if (!alreadyAtFinale && (lastAired || hasMark)) {
          setConfirmDone(true);
          return;
        }
      } else if (progress) {
        // Фильм досмотрен — сбрасываем старую метку времени
        removeProgress(title.id);
      }
    }
    setStatus(title.id, status);
  }

  function confirmMarkToFinale() {
    if (lastAired) {
      saveProgress(title, {
        season: lastAired[0],
        episode: lastAired[1],
        episodeName: episodeName(seasons, lastAired),
        watched: true,
      });
    } else {
      removeProgress(title.id);
    }
    setStatus(title.id, "done");
    setConfirmDone(false);
  }

  const audioLabel = formatAudio(entry.audioTrack, entry.audioNote);

  function openAudioEditor() {
    setNoteDraft(entry?.audioNote ?? "");
    setEditingAudio(true);
  }

  return (
    <>
      <div className="flex flex-col gap-3 rounded-2xl border border-white/10 p-3">
        <div className="flex flex-wrap gap-1.5">
          {statuses.map((status) => (
            <Chip
              key={status}
              active={entry.status === status}
              onClick={() => handleStatusClick(status)}
            >
              {STATUS_LABELS[status]}
            </Chip>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-sm text-white/50">С кем:</span>
          {companies.map((company) => (
            <Chip
              key={company.id}
              active={entry.companies.includes(company.id)}
              onClick={() => toggleCompany(title.id, company.id)}
            >
              {company.name}
            </Chip>
          ))}
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-white/50">Озвучка:</span>
            {audioLabel ? (
              <>
                <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/85">
                  🎙 {audioLabel}
                </span>
                {!editingAudio && (
                  <button
                    type="button"
                    onClick={openAudioEditor}
                    className="text-xs text-white/40 underline-offset-4 hover:text-white/75 hover:underline"
                  >
                    изменить
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setAudio(title.id, undefined, undefined);
                    setEditingAudio(false);
                  }}
                  className="text-xs text-white/40 underline-offset-4 hover:text-white/75 hover:underline"
                >
                  убрать
                </button>
              </>
            ) : !editingAudio ? (
              <button
                type="button"
                onClick={openAudioEditor}
                className="rounded-full border border-dashed border-white/20 px-3 py-1 text-xs text-white/60 transition hover:border-amber-400/50 hover:text-white"
              >
                + Указать перевод
              </button>
            ) : null}
          </div>
          {editingAudio && (
            <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
              <div className="flex flex-wrap items-center gap-1">
                <span className="mr-1 text-xs text-white/45">Дорожка:</span>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((track) => {
                  const active = entry.audioTrack === track;
                  return (
                    <button
                      key={track}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setAudio(
                          title.id,
                          active ? undefined : track,
                          noteDraft,
                        )
                      }
                      className={`h-7 min-w-7 rounded-lg px-2 text-xs font-semibold transition ${
                        active
                          ? "bg-amber-400 text-black"
                          : "border border-white/15 text-white/65 hover:text-white"
                      }`}
                    >
                      {track}
                    </button>
                  );
                })}
              </div>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  setAudio(title.id, entry.audioTrack, noteDraft);
                  setEditingAudio(false);
                }}
                className="flex gap-2"
              >
                <input
                  value={noteDraft}
                  onChange={(event) => setNoteDraft(event.target.value)}
                  maxLength={60}
                  placeholder="Заметка (например: LostFilm, HDRezka, субтитры)"
                  aria-label="Название озвучки или заметка"
                  className="min-w-0 flex-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-sm outline-none placeholder:text-white/30 focus:border-amber-400/60"
                />
                <button
                  type="submit"
                  className="shrink-0 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-black transition hover:bg-amber-300"
                >
                  Готово
                </button>
              </form>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            removeFromLibrary(title.id);
            removeProgress(title.id);
          }}
          className="self-start text-xs text-white/40 underline-offset-4 hover:text-white/70 hover:underline"
        >
          Убрать из списков
        </button>
      </div>

      {confirmDone && (
        <ConfirmDoneModal
          current={
            progress?.season && progress?.episode
              ? [progress.season, progress.episode]
              : undefined
          }
          lastAired={lastAired}
          hasUpcoming={hasUpcoming}
          onConfirmFinale={confirmMarkToFinale}
          onClose={() => setConfirmDone(false)}
        />
      )}
    </>
  );
}

function ConfirmDoneModal({
  current,
  lastAired,
  hasUpcoming,
  onConfirmFinale,
  onClose,
}: {
  current?: [number, number];
  lastAired?: [number, number];
  hasUpcoming: boolean;
  onConfirmFinale: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const finaleLabel = lastAired ? `${lastAired[0]}×${lastAired[1]}` : null;

  return (
    <div
      className="fixed inset-0 z-50 flex animate-fade-in items-end justify-center bg-black/60 sm:items-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Подтвердить статус «Просмотрено»"
        onClick={(event) => event.stopPropagation()}
        className="flex w-full max-w-md animate-sheet-up flex-col gap-4 rounded-t-2xl border border-white/15 bg-[#17171f] p-5 sm:animate-pop-in sm:rounded-2xl"
      >
        <h3 className="text-lg font-semibold">
          {finaleLabel
            ? `Отметить сериал до ${finaleLabel} как просмотренный?`
            : "Отметить сериал как просмотренный?"}
        </h3>
        <div className="flex flex-col gap-2 text-sm leading-relaxed text-white/70">
          {current && (
            <p>
              Сейчас у вас стоит метка:{" "}
              <span className="font-semibold text-white">
                сезон {current[0]}, серия {current[1]}
              </span>
              .
            </p>
          )}
          {finaleLabel ? (
            <p>
              {current
                ? `Метка перенесётся на последнюю вышедшую серию (${finaleLabel}).`
                : `Поставим метку на последнюю вышедшую серию (${finaleLabel}).`}
              {hasUpcoming
                ? " Когда выйдут новые серии, мы покажем их в «Вышло новое»."
                : " Если выйдут новые серии, мы покажем их в «Вышло новое»."}
            </p>
          ) : (
            <p>Текущая метка будет сброшена.</p>
          )}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-white/15 py-3 text-sm text-white/80 transition hover:border-white/35"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={onConfirmFinale}
            className="flex-1 rounded-xl bg-amber-400 py-3 text-sm font-semibold text-black transition hover:bg-amber-300"
          >
            {finaleLabel ? `Да, до ${finaleLabel}` : "Отметить"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full px-3 py-1.5 text-sm transition ${
        active
          ? "bg-amber-400 font-semibold text-black"
          : "border border-white/15 text-white/70 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}
