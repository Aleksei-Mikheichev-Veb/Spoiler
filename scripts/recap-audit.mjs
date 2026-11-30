// Аудит раскрытий в пересказах: показывает, как выглядит карточка героя
// ДО и ПОСЛЕ каждой точки смены имени, лица, актёра, revealFrom, mergedInto
// (а с флагом --all — и каждой смены описания about).
//
// Запуск:
//   npm run recap:audit                       — все раскрытия по всей базе
//   npm run recap:audit -- 1112513            — конкретный сериал (по id или названию)
//   npm run recap:audit -- кольца --all       — включая все смены описаний about
//   npm run recap:audit -- 1112513 --hero halbrand — вся история одного героя
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const args = process.argv.slice(2);
const showAllAbout = args.includes("--all") || args.includes("--about");
let heroFilter = null;
const queryParts = [];
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--all" || arg === "--about" || arg === "all") continue;
  if (arg === "--hero" && args[i + 1]) {
    heroFilter = args[++i].toLowerCase();
    continue;
  }
  if (arg.startsWith("--hero=") || arg.startsWith("hero=")) {
    heroFilter = arg.slice(arg.indexOf("=") + 1).toLowerCase();
    continue;
  }
  queryParts.push(arg);
}
const showAll = showAllAbout || args.includes("all");
const query = queryParts.join(" ").trim().toLowerCase();

const key = ([season, episode]) => `${season}×${episode}`;
const isAfter = (a, b) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
const sameKey = (a, b) => a[0] === b[0] && a[1] === b[1];
const compareKey = (a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]);

const files = ["recaps", "franchises"].flatMap((folder) => {
  const dir = path.join(root, "data", folder);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => path.join("data", folder, name));
});

// Повторяет логику src/components/Characters.tsx, чтобы аудит показывал
// ровно то, что видит зритель на экране при заданной границе last.
function snapshotAt(character, last) {
  const boundary = last ?? [1, 1];
  return (character.about ?? [])
    .filter((item) => !isAfter(item.from, boundary))
    .at(-1);
}

function facesOf(entry, labelOverride) {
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

function knownCharacters(characters, last) {
  const boundary = last ?? [1, 1];
  const known = new Map();
  for (const character of characters) {
    const snapshot = snapshotAt(character, last);
    if (!snapshot) continue;
    const hidden = Boolean(
      character.revealFrom && (!last || isAfter(character.revealFrom, last)),
    );
    const portrait = (character.portraits ?? [])
      .filter((item) => !isAfter(item.from, boundary))
      .at(-1);
    const current = portrait
      ? { ...character, actor: portrait.actor, photo: portrait.photo }
      : { ...character };
    const renamed = (character.about ?? [])
      .filter((item) => item.name && !isAfter(item.from, boundary))
      .at(-1);
    if (renamed?.name) current.name = renamed.name;
    const faces = hidden
      ? []
      : (character.faces ?? []).filter((face) => !isAfter(face.from, boundary));
    if (faces.length === 1) {
      current.actor = faces[0].actor;
      current.photo = faces[0].photo;
    }
    known.set(character.id, {
      faces: faces.length > 1 ? faces : [],
      character: hidden
        ? { ...current, photo: undefined, actor: undefined }
        : current,
      text: snapshot.text,
      hidden,
      mergedIntoId: null,
    });
  }

  const byId = new Map(characters.map((c) => [c.id, c]));
  const activeMergeTarget = (id) => {
    const visited = new Set([id]);
    let current = byId.get(id);
    let targetId = null;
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

  const mergedFacesByTarget = new Map();
  const aliases = new Map();
  for (const character of characters) {
    if (!known.has(character.id)) continue;
    const targetId = activeMergeTarget(character.id);
    if (!targetId) continue;
    aliases.set(character.id, targetId);
    const added = facesOf(known.get(character.id), character.mergedInto?.label);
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
    if (combined.length > 1) target.faces = combined;
  }

  for (const [sourceId, targetId] of aliases) {
    const target = known.get(targetId);
    if (target) {
      known.set(sourceId, { ...target, mergedIntoId: targetId });
    }
  }

  return known;
}

function episodeOrder(data) {
  const list = [];
  for (const season of data.seasons ?? []) {
    for (const ep of season.episodes ?? []) {
      list.push([season.season, ep.episode]);
    }
  }
  return list;
}

function prevBoundary(order, at) {
  const idx = order.findIndex((item) => sameKey(item, at));
  if (idx > 0) return order[idx - 1];
  if (idx === 0) return undefined;
  // Если серии нет в списке (например, ещё не пересказана), берём ближайшую до неё
  return order.filter((item) => isAfter(at, item)).at(-1);
}

function formatState(entry) {
  if (!entry) return "(герой ещё не появился)";
  const { character, hidden, faces, text, mergedIntoId } = entry;
  let visual;
  if (hidden) {
    visual = "фото: ? (скрыто)";
  } else if (faces.length > 0) {
    visual = `лица: [${faces.map((f) => `${f.label}: ${f.actor || "без актёра"}`).join(" | ")}]`;
  } else if (character.actor || character.photo) {
    visual = `актёр: ${character.actor || "—"}`;
  } else {
    visual = "без фото";
  }
  const mergedTag = mergedIntoId ? ` [слито → ${mergedIntoId}]` : "";
  const shortText = text.length > 140 ? `${text.slice(0, 137)}…` : text;
  return `«${character.name}»${mergedTag} · ${visual}\n      ${shortText}`;
}

function collectEvents(character, includeAbout) {
  const byPoint = new Map();
  const add = (at, kind) => {
    const k = key(at);
    if (!byPoint.has(k)) byPoint.set(k, { at, kinds: [] });
    if (!byPoint.get(k).kinds.includes(kind)) byPoint.get(k).kinds.push(kind);
  };

  const first = character.about?.[0]?.from;
  if (character.revealFrom) add(character.revealFrom, "раскрытие лица (revealFrom)");
  for (const entry of character.about ?? []) {
    if (entry.name) add(entry.from, `смена имени → «${entry.name}»`);
    else if (includeAbout && first && !sameKey(entry.from, first)) {
      add(entry.from, "обновление about");
    }
  }
  for (const portrait of character.portraits ?? []) {
    if (!first || isAfter(portrait.from, first)) {
      add(portrait.from, `смена актёра → ${portrait.actor}`);
    }
  }
  for (const face of character.faces ?? []) {
    if (!first || isAfter(face.from, first)) {
      add(face.from, `новое лицо «${face.label}» (${face.actor})`);
    }
  }
  if (character.mergedInto) {
    add(character.mergedInto.from, `слияние → ${character.mergedInto.id}`);
  }

  return [...byPoint.values()].sort((a, b) => compareKey(a.at, b.at));
}

let matchedFiles = 0;
let totalEvents = 0;

for (const file of files) {
  const data = JSON.parse(readFileSync(path.join(root, file), "utf8"));
  const title = data.title ?? data.name ?? file;
  const idStr = String(data.titleId ?? data.id ?? "");
  if (
    query &&
    !title.toLowerCase().includes(query) &&
    !idStr.toLowerCase().includes(query) &&
    !file.toLowerCase().includes(query)
  ) {
    continue;
  }
  matchedFiles++;

  const characters = data.characters ?? [];
  const order = episodeOrder(data);
  const includeAbout = showAll || Boolean(heroFilter);

  const items = [];
  for (const character of characters) {
    if (
      heroFilter &&
      !character.id.toLowerCase().includes(heroFilter) &&
      !character.name.toLowerCase().includes(heroFilter)
    ) {
      continue;
    }
    const events = collectEvents(character, includeAbout);
    if (events.length > 0) items.push({ character, events });
  }

  if (items.length === 0) {
    if (query) {
      console.log(`${title}: спец-раскрытий (имя/лицо/актёр/слияние) нет. Добавь --all, чтобы посмотреть все смены about.`);
    }
    continue;
  }

  const count = items.reduce((sum, item) => sum + item.events.length, 0);
  totalEvents += count;
  console.log(`\n=== ${title} (${idStr || file}) — точек: ${count} ===`);

  for (const { character, events } of items) {
    console.log(`\n[${character.id}] ${character.name} (появляется в ${key(character.about[0].from)})`);
    for (const event of events) {
      const beforeAt = prevBoundary(order, event.at);
      const beforeMap = beforeAt ? knownCharacters(characters, beforeAt) : new Map();
      const afterMap = knownCharacters(characters, event.at);
      const beforeLabel = beforeAt ? `до (после ${key(beforeAt)})` : "до (начало)";
      console.log(`  @${key(event.at)} — ${event.kinds.join("; ")}`);
      console.log(`    ${beforeLabel}: ${formatState(beforeMap.get(character.id))}`);
      console.log(`    после (${key(event.at)}): ${formatState(afterMap.get(character.id))}`);
    }
  }
}

if (matchedFiles === 0) {
  console.log(`Не найдено пересказов по запросу «${query}».`);
  process.exitCode = 1;
} else if (!query) {
  console.log(`\nВсего файлов: ${matchedFiles}, точек раскрытий: ${totalEvents}.`);
  console.log(`Для одного сериала (включая все смены about): npm run recap:audit -- <id или название> --all`);
}
