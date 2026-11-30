"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SafeImage } from "@/components/SafeImage";
import { isAfter, type EpisodeKey } from "@/lib/episodes";
import { snapshotAt, useRecapBoundary } from "@/lib/recap-boundary";
import type { Season } from "@/lib/poiskkino";
import type { Character, Face } from "@/lib/recaps";

// Герой с описанием, которое можно показать к текущему моменту
export interface KnownCharacter {
  character: Character;
  text: string;
  // Лицо и актёр пока скрыты — иначе спойлер
  hidden: boolean;
  // Лица, которые уже можно показать (у героев из двух времён)
  faces: Face[];
}

export type KnownCharacters = Map<string, KnownCharacter>;

// Собирает лица героя (для объединения при слиянии карточек)
function facesOf(entry: KnownCharacter, labelOverride?: string): Face[] {
  if (entry.hidden) return [];
  if (entry.faces.length > 0) return entry.faces;
  const { character } = entry;
  if (!character.actor && !character.photo) return [];
  return [
    {
      label: labelOverride ?? character.faceLabel ?? character.name,
      from: character.about[0]?.from ?? [1, 1],
      actor: character.actor ?? "",
      photo: character.photo,
    },
  ];
}

export function knownCharacters(
  characters: Character[],
  last: EpisodeKey | undefined,
): KnownCharacters {
  const boundary: EpisodeKey = last ?? [1, 1];
  const known: KnownCharacters = new Map();
  for (const character of characters) {
    const snapshot = snapshotAt(character, last);
    if (!snapshot) continue;
    const hidden = Boolean(
      character.revealFrom && (!last || isAfter(character.revealFrom, last)),
    );
    // Если актёр сменился по ходу сериала — берём того, кто играет сейчас
    const portrait = character.portraits
      ?.filter((item) => !isAfter(item.from, boundary))
      .at(-1);
    const current = portrait
      ? { ...character, actor: portrait.actor, photo: portrait.photo }
      : { ...character };
    // Имя могло смениться по ходу сериала — берём последнее известное
    const renamed = character.about
      .filter((item) => item.name && !isAfter(item.from, boundary))
      .at(-1);
    if (renamed?.name) current.name = renamed.name;
    // Фракция/дом тоже могла смениться (или раскрыться) по ходу сериала
    const regrouped = character.about
      .filter((item) => item.group && !isAfter(item.from, boundary))
      .at(-1);
    if (regrouped?.group) current.group = regrouped.group;
    const faces = hidden
      ? []
      : (character.faces ?? []).filter((face) => !isAfter(face.from, boundary));
    // Пока открыто одно лицо — обычная карточка с ним
    if (faces.length === 1) {
      current.actor = faces[0].actor;
      current.photo = faces[0].photo;
    }
    known.set(character.id, {
      faces: faces.length > 1 ? faces : [],
      // Фото и актёра убираем прямо из данных, чтобы они не попали в разметку
      character: hidden
        ? { ...current, photo: undefined, actor: undefined }
        : current,
      text: snapshot.text,
      hidden,
    });
  }

  // Тайная личность: с серии mergedInto.from карточка вливается в целевую
  // (поддерживает 3+ карточки и цепочки A → B → C)
  const byId = new Map(characters.map((character) => [character.id, character]));
  const activeMergeTarget = (id: string): string | null => {
    const visited = new Set<string>([id]);
    let current = byId.get(id);
    let targetId: string | null = null;
    while (
      current?.mergedInto &&
      !isAfter(current.mergedInto.from, boundary) &&
      !visited.has(current.mergedInto.id)
    ) {
      const nextId = current.mergedInto.id;
      if (!known.has(nextId)) break;
      visited.add(nextId);
      targetId = nextId;
      current = byId.get(nextId);
    }
    return targetId;
  };

  const mergedFacesByTarget = new Map<string, Face[]>();
  const aliases = new Map<string, string>();
  for (const character of characters) {
    if (!known.has(character.id)) continue;
    const targetId = activeMergeTarget(character.id);
    if (!targetId) continue;
    aliases.set(character.id, targetId);
    const sourceEntry = known.get(character.id)!;
    const added = facesOf(sourceEntry, character.mergedInto?.label);
    if (added.length > 0) {
      const list = mergedFacesByTarget.get(targetId) ?? [];
      list.push(...added);
      mergedFacesByTarget.set(targetId, list);
    }
  }

  for (const [targetId, extraFaces] of mergedFacesByTarget) {
    const target = known.get(targetId);
    if (!target) continue;
    const combined = [...facesOf(target), ...extraFaces];
    if (combined.length > 1) {
      target.faces = combined;
    }
  }

  // Старые ссылки [[mergedId|…]] в тексте ведут на объединённую карточку
  for (const [sourceId, targetId] of aliases) {
    const target = known.get(targetId);
    if (target) known.set(sourceId, target);
  }

  return known;
}

// Текст пересказа, где упоминания героев размечены как [[id|Имя]]
export function RichText({
  text,
  known,
}: {
  text: string;
  known: KnownCharacters;
}) {
  const parts = text.split(/(\[\[[a-z0-9-]+\|[^\]]+\]\])/g);
  return (
    <>
      {parts.map((part, index) => {
        const match = part.match(/^\[\[([a-z0-9-]+)\|([^\]]+)\]\]$/);
        if (!match) return <Fragment key={index}>{part}</Fragment>;
        const [, id, label] = match;
        const entry = known.get(id);
        // Герой ещё не появился к метке — выводим просто текст
        if (!entry) return <Fragment key={index}>{label}</Fragment>;
        return <CharacterLink key={index} label={label} entry={entry} />;
      })}
    </>
  );
}

// Имя героя: на компьютере карточка всплывает при наведении,
// на телефоне — выезжает снизу по нажатию
function CharacterLink({
  label,
  entry,
}: {
  label: string;
  entry: KnownCharacter;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [popover, setPopover] = useState<{
    top: number;
    left: number;
    // Карточка над именем, чтобы курсор её не закрывал. Если сверху
    // не хватает места — под именем
    above: boolean;
  } | null>(null);
  const [sheet, setSheet] = useState(false);

  // Карточка привязана к месту на экране — при прокрутке прячем её
  useEffect(() => {
    if (!popover) return;
    const close = () => setPopover(null);
    window.addEventListener("scroll", close, { passive: true });
    return () => window.removeEventListener("scroll", close);
  }, [popover]);

  function openPopover() {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const width = 288;
    // Примерная высота карточки с фото (при 3+ лицах карточка выше)
    const above = rect.top > (entry.faces.length > 2 ? 240 : 160);
    setPopover({
      top: above ? rect.top - 8 : rect.bottom + 8,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      above,
    });
  }

  function handleClick() {
    // На устройствах без мыши наведения нет — показываем карточку снизу
    if (window.matchMedia("(hover: none)").matches) {
      setSheet(true);
    } else if (popover) {
      setPopover(null);
    } else {
      openPopover();
    }
  }

  return (
    <>
      <button
        ref={ref}
        type="button"
        onClick={handleClick}
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") openPopover();
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") setPopover(null);
        }}
        onBlur={() => setPopover(null)}
        className="inline cursor-pointer border-b border-dotted border-amber-400/70 text-inherit transition hover:text-amber-300"
      >
        {label}
      </button>
      {/* Карточку выводим в конец страницы: имя стоит внутри абзаца <p>,
          а блоки внутри абзаца в HTML запрещены */}
      {popover &&
        createPortal(
          // Сдвиг вверх — на внешнем блоке, анимация — на внутреннем:
          // иначе анимация перебивает сдвиг и карточка прыгает
          <div
            role="tooltip"
            style={{
              top: popover.top,
              left: popover.left,
              transform: popover.above ? "translateY(-100%)" : undefined,
            }}
            className="pointer-events-none fixed z-50 w-72"
          >
            <div className="animate-pop-in rounded-xl border border-white/15 bg-[#17171f] p-3 shadow-2xl">
              <CharacterCard entry={entry} />
            </div>
          </div>,
          document.body,
        )}
      {sheet &&
        createPortal(
          <CharacterSheet entry={entry} onClose={() => setSheet(false)} />,
          document.body,
        )}
    </>
  );
}

// Карточка, выезжающая снизу экрана на телефоне
function CharacterSheet({
  entry,
  onClose,
}: {
  entry: KnownCharacter;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex animate-fade-in items-end bg-black/60"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label={entry.character.name}
        onClick={(event) => event.stopPropagation()}
        className="w-full animate-sheet-up rounded-t-2xl border-t border-white/15 bg-[#17171f] p-4 pb-8"
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20" />
        <CharacterCard entry={entry} />
        <button
          type="button"
          onClick={onClose}
          className="mt-4 w-full rounded-xl border border-white/15 py-3 text-sm"
        >
          Закрыть
        </button>
      </div>
    </div>
  );
}

// Герой из двух и более времён/обликов: лица рядом, под каждым — подпись и актёр
function FacesRow({ faces, name }: { faces: Face[]; name: string }) {
  return (
    <ul className="grid grid-cols-2 gap-2">
      {faces.map((face, index) => (
        <li key={`${face.label}-${index}`} className="flex min-w-0 gap-2">
          <Portrait
            character={{ id: face.label, name, photo: face.photo, about: [] }}
            className="h-16 w-12"
            sizes="48px"
          />
          <div className="flex min-w-0 flex-col text-xs leading-tight">
            <span className="text-white/70">{face.label}</span>
            {face.actor && (
              <span className="text-white/45">{face.actor}</span>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function CharacterCard({ entry }: { entry: KnownCharacter }) {
  const { character, text } = entry;
  if (entry.faces.length > 0) {
    return (
      <div className="flex flex-col gap-2 text-left">
        <span className="font-semibold text-white">{character.name}</span>
        <FacesRow faces={entry.faces} name={character.name} />
        <span className="text-sm leading-snug text-white/80">{text}</span>
      </div>
    );
  }
  return (
    <div className="flex gap-3 text-left">
      <Portrait
        character={character}
        hidden={entry.hidden}
        className="h-24 w-[72px]"
        sizes="72px"
      />
      <div className="flex min-w-0 flex-col gap-1">
        <span className="font-semibold text-white">{character.name}</span>
        {character.actor && (
          <span className="text-xs text-white/45">актёр: {character.actor}</span>
        )}
        <span className="text-sm leading-snug text-white/80">{text}</span>
      </div>
    </div>
  );
}

function Portrait({
  character,
  hidden = false,
  className,
  sizes,
}: {
  character: Character;
  hidden?: boolean;
  className: string;
  sizes: string;
}) {
  // Скрытое лицо — знак вопроса, иначе инициалы, если нет фото
  const initials = hidden
    ? "?"
    : character.name
        .split(" ")
        .map((word) => word[0])
        .slice(0, 2)
        .join("");
  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-lg bg-white/10 ${className}`}
    >
      <SafeImage
        src={character.photo}
        sizes={sizes}
        className="object-cover"
        variant="person"
        fallback={
          <span className="absolute inset-0 flex items-center justify-center text-lg font-semibold text-white/40">
            {initials}
          </span>
        }
      />
    </div>
  );
}

// Блок «Персонажи» для сериалов с нашей базой героев:
// только те, кто уже появился к метке, с описанием на этот момент
export function CharacterGrid({
  titleId,
  characters,
  seasons,
  now,
}: {
  titleId: number;
  characters: Character[];
  seasons: Season[];
  now: number;
}) {
  const { last } = useRecapBoundary(titleId, seasons, now);
  return (
    <CharacterList
      characters={characters}
      last={last}
      hint={
        last
          ? "Только те, кого вы уже видели, — без спойлеров."
          : "Главные герои первой серии. Отметьте, где остановились, — и список дополнится."
      }
    />
  );
}

const SEARCH_MIN_CHARACTERS = 10;
const OTHER_GROUP = "__other__";

function normalizeSearch(value: string): string {
  return value.trim().toLowerCase().replaceAll("ё", "е");
}

function matchesQuery(entry: KnownCharacter, needle: string): boolean {
  if (!needle) return true;
  const { character, faces } = entry;
  if (normalizeSearch(character.name).includes(needle)) return true;
  if (character.actor && normalizeSearch(character.actor).includes(needle)) {
    return true;
  }
  if (character.group && normalizeSearch(character.group).includes(needle)) {
    return true;
  }
  return faces.some(
    (face) =>
      normalizeSearch(face.actor).includes(needle) ||
      normalizeSearch(face.label).includes(needle),
  );
}

function CharacterGridCard({ entry }: { entry: KnownCharacter }) {
  if (entry.faces.length > 0) {
    return (
      <li className="flex flex-col gap-2 rounded-xl border border-white/10 p-3">
        <span className="font-semibold">{entry.character.name}</span>
        <FacesRow faces={entry.faces} name={entry.character.name} />
        <span className="text-sm leading-snug text-white/75">{entry.text}</span>
      </li>
    );
  }
  return (
    <li className="flex gap-3 rounded-xl border border-white/10 p-3">
      <Portrait
        character={entry.character}
        hidden={entry.hidden}
        className="h-20 w-[60px]"
        sizes="60px"
      />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-semibold">{entry.character.name}</span>
        {entry.character.actor && (
          <span className="text-xs text-white/45">{entry.character.actor}</span>
        )}
        <span className="text-sm leading-snug text-white/75">{entry.text}</span>
      </div>
    </li>
  );
}

// Список героев, известных к моменту last (сериал или киновселенная)
export function CharacterList({
  characters,
  last,
  hint,
}: {
  characters: Character[];
  last: EpisodeKey | undefined;
  hint: string;
}) {
  const [query, setQuery] = useState("");
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);

  // Слитые карточки (mergedInto) ссылаются на тот же объект — убираем дубли
  const known = [...new Set(knownCharacters(characters, last).values())];
  if (known.length === 0) return null;

  const groupCounts = new Map<string, number>();
  let ungroupedCount = 0;
  for (const entry of known) {
    const group = entry.character.group?.trim();
    if (group) {
      groupCounts.set(group, (groupCounts.get(group) ?? 0) + 1);
    } else {
      ungroupedCount++;
    }
  }
  const groups = [...groupCounts.keys()];
  const hasGroups = groups.length >= 2;
  const showSearch = known.length >= SEARCH_MIN_CHARACTERS || hasGroups;

  const activeGroup =
    selectedGroup === OTHER_GROUP
      ? ungroupedCount > 0
        ? OTHER_GROUP
        : null
      : selectedGroup && groupCounts.has(selectedGroup)
        ? selectedGroup
        : null;

  const needle = normalizeSearch(query);
  const filtered = known.filter((entry) => {
    if (activeGroup === OTHER_GROUP) {
      if (entry.character.group?.trim()) return false;
    } else if (activeGroup) {
      if (entry.character.group?.trim() !== activeGroup) return false;
    }
    return matchesQuery(entry, needle);
  });

  const isFiltered = Boolean(needle || activeGroup);
  const showGrouped = hasGroups && !activeGroup && !needle;

  const sections = showGrouped
    ? [
        ...groups.map((group) => ({
          key: group,
          label: group,
          items: filtered.filter(
            (entry) => entry.character.group?.trim() === group,
          ),
        })),
        ...(ungroupedCount > 0
          ? [
              {
                key: OTHER_GROUP,
                label: "Остальные",
                items: filtered.filter(
                  (entry) => !entry.character.group?.trim(),
                ),
              },
            ]
          : []),
      ].filter((section) => section.items.length > 0)
    : null;

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="text-xl font-bold">
          Персонажи
          {known.length >= SEARCH_MIN_CHARACTERS && (
            <span className="ml-2 text-base font-normal text-white/45">
              {isFiltered ? `${filtered.length} из ${known.length}` : known.length}
            </span>
          )}
        </h2>
        <p className="text-sm text-white/50">{hint}</p>
      </div>

      {showSearch && (
        <div className="flex flex-col gap-3">
          <div className="relative max-w-sm">
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Поиск по имени или актёру"
              aria-label="Поиск по персонажам"
              autoComplete="off"
              className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 pr-9 text-base outline-none placeholder:text-white/40 focus:border-amber-400/60 sm:text-sm"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Очистить поиск"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md px-1.5 py-0.5 text-sm text-white/50 transition hover:text-white"
              >
                ×
              </button>
            )}
          </div>

          {hasGroups && (
            <div
              role="group"
              aria-label="Фильтр по фракциям"
              className="flex flex-wrap gap-2"
            >
              <button
                type="button"
                aria-pressed={activeGroup === null}
                onClick={() => setSelectedGroup(null)}
                className={`rounded-full px-3 py-1 text-sm transition ${
                  activeGroup === null
                    ? "bg-amber-400 font-semibold text-black"
                    : "border border-white/15 text-white/70 hover:text-white"
                }`}
              >
                Все{" "}
                <span className={activeGroup === null ? "opacity-70" : "text-white/40"}>
                  {known.length}
                </span>
              </button>
              {groups.map((group) => {
                const selected = activeGroup === group;
                return (
                  <button
                    key={group}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSelectedGroup(selected ? null : group)}
                    className={`rounded-full px-3 py-1 text-sm transition ${
                      selected
                        ? "bg-amber-400 font-semibold text-black"
                        : "border border-white/15 text-white/70 hover:text-white"
                    }`}
                  >
                    {group}{" "}
                    <span className={selected ? "opacity-70" : "text-white/40"}>
                      {groupCounts.get(group)}
                    </span>
                  </button>
                );
              })}
              {ungroupedCount > 0 && (
                <button
                  type="button"
                  aria-pressed={activeGroup === OTHER_GROUP}
                  onClick={() =>
                    setSelectedGroup(
                      activeGroup === OTHER_GROUP ? null : OTHER_GROUP,
                    )
                  }
                  className={`rounded-full px-3 py-1 text-sm transition ${
                    activeGroup === OTHER_GROUP
                      ? "bg-amber-400 font-semibold text-black"
                      : "border border-white/15 text-white/70 hover:text-white"
                  }`}
                >
                  Остальные{" "}
                  <span
                    className={
                      activeGroup === OTHER_GROUP ? "opacity-70" : "text-white/40"
                    }
                  >
                    {ungroupedCount}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 p-4 text-sm text-white/60">
          <span>Никого не нашлось.</span>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setSelectedGroup(null);
            }}
            className="rounded-lg border border-white/15 px-2.5 py-1 text-white/80 transition hover:border-amber-400/60 hover:text-white"
          >
            Сбросить
          </button>
        </div>
      ) : sections ? (
        <div className="flex flex-col gap-6">
          {sections.map((section) => (
            <div key={section.key} className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-white/70">
                {section.label}{" "}
                <span className="font-normal text-white/40">
                  {section.items.length}
                </span>
              </h3>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {section.items.map((entry) => (
                  <CharacterGridCard key={entry.character.id} entry={entry} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((entry) => (
            <CharacterGridCard key={entry.character.id} entry={entry} />
          ))}
        </ul>
      )}
    </section>
  );
}
