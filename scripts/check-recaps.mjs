// Проверяет пересказы в data/recaps и data/franchises на ошибки,
// которые легко пропустить глазами. Запуск: npm run check:recaps
// Правила, которые здесь проверяются, описаны в docs/recaps.md
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const files = ["recaps", "franchises"].flatMap((folder) => {
  const dir = path.join(root, "data", folder);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => path.join("data", folder, name));
});

const key = ([season, episode]) => `${season}×${episode}`;
// a позже b
const isAfter = (a, b) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
const MENTION = /\[\[([a-z0-9-]+)\|([^\]]+)\]\]/g;
const stripMarkup = (text) => text.replace(MENTION, "$2");

// Слова и обороты, которые выдают знание будущих серий
const HINT_PATTERNS = [
  /пока\s+ещ[ёе]/gi,
  /как\s+(?:потом\s+|позже\s+)?(?:окажется|выяснится|станет\s+ясно|станет\s+известно)/gi,
  /(?:позже|вскоре)\s+(?:окажется|выяснится|станет\s+известно|узна[ею]т)/gi,
  /впоследствии/gi,
  /в\s+дальнейшем/gi,
  /роков(?:ой|ая|ое|ую|ые|ых|ым|ыми)/gi,
  /ещ[ёе]\s+(?:сыграет|аукнется|верн[ёе]тся|проявит\s+себя|даст\s+о\s+себе\s+знать)/gi,
  /суждено/gi,
  /возможно,?\s+(?:жив[аы]?|выжил[аи]?)/gi,
  /не\s+подозрева(?:я|ет|ют|л|ла|ли)/gi,
  /затишье\s+перед/gi,
  /предвестник(?:ом|а|и|ов)?/gi,
];

// Контроль объёма пересказа серии (без разметки [[id|…]]).
// Верхняя граница мягкая: важные события никогда не вырезаем ради лимита.
const MIN_EPISODE_CHARS = 250;
const MAX_EPISODE_CHARS = 2200;

// Регулярка для поиска будущего имени с учётом русских падежей
function buildNamePattern(name) {
  const words = name.trim().split(/\s+/);
  const parts = words.map((word) => {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (word.length >= 4) {
      const stem = word.replace(/[аяоеёуюиыьй]$/i, "");
      const base = stem.length >= 3 ? stem : word;
      return `${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[а-яё]{0,3}`;
    }
    return escaped;
  });
  return new RegExp(
    `(?<![а-яёa-z0-9-])${parts.join("\\s+")}(?![а-яёa-z0-9-])`,
    "i",
  );
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

let errorCount = 0;
let warningCount = 0;

for (const file of files) {
  const errors = [];
  const warnings = [];
  const data = JSON.parse(readFileSync(path.join(root, file), "utf8"));
  const characters = data.characters ?? [];
  const byId = new Map(characters.map((character) => [character.id, character]));

  // Герои
  for (const character of characters) {
    const name = `${character.id} (${character.name})`;
    if (!character.about?.length) {
      errors.push(`${name}: нет ни одного описания`);
      continue;
    }
    // Описания, смены актёра и лица — строго по порядку серий
    for (const [field, list] of [
      ["about", character.about],
      ["portraits", character.portraits ?? []],
    ]) {
      for (let i = 1; i < list.length; i++) {
        if (!isAfter(list[i].from, list[i - 1].from)) {
          errors.push(`${name}: ${field} не по порядку (${key(list[i].from)})`);
        }
      }
    }
    const first = character.about[0].from;
    for (const face of character.faces ?? []) {
      if (isAfter(first, face.from)) {
        errors.push(`${name}: лицо «${face.label}» с ${key(face.from)} — раньше, чем герой появился (${key(first)})`);
      }
    }
    if (character.faces && (character.actor || character.photo)) {
      warnings.push(`${name}: при faces поля actor и photo не используются`);
    }
    // Слияние карточек («Тайная личность»)
    if (character.mergedInto) {
      const merge = character.mergedInto;
      const target = byId.get(merge.id);
      if (merge.id === character.id) {
        errors.push(`${name}: mergedInto указывает на самого себя`);
      } else if (!target) {
        errors.push(`${name}: mergedInto указывает на несуществующего героя «${merge.id}»`);
      } else {
        // Проверка на циклы в цепочке слияний
        const visited = new Set([character.id]);
        let cursor = target;
        while (cursor?.mergedInto) {
          if (visited.has(cursor.id)) {
            errors.push(`${name}: цикл в цепочке mergedInto`);
            break;
          }
          visited.add(cursor.id);
          cursor = byId.get(cursor.mergedInto.id);
        }
        if (isAfter(first, merge.from)) {
          errors.push(
            `${name}: mergedInto с ${key(merge.from)} — раньше, чем герой появился (${key(first)})`,
          );
        }
        const targetFirst = target.about?.[0]?.from;
        if (targetFirst && isAfter(targetFirst, merge.from)) {
          errors.push(
            `${name}: mergedInto с ${key(merge.from)} — раньше, чем появился «${merge.id}» (${key(targetFirst)})`,
          );
        }
        for (const entry of character.about) {
          if (!isAfter(merge.from, entry.from)) {
            warnings.push(
              `${name}: описание с ${key(entry.from)} не покажется — с ${key(merge.from)} карточка сливается с «${merge.id}»`,
            );
          }
        }
      }
    }
    // Фото: откуда скачивать и скачано ли
    const photos = [
      character,
      ...(character.portraits ?? []),
      ...(character.faces ?? []),
    ].filter((item) => item.photo);
    for (const item of photos) {
      if (!item.photoSource) {
        errors.push(`${name}: у фото ${item.photo} нет photoSource`);
      } else if (!existsSync(path.join(root, "public", item.photo))) {
        warnings.push(`${name}: фото ${item.photo} не скачано (npm run photos)`);
      }
    }
    if (photos.length === 0 && !character.faces) {
      warnings.push(`${name}: без фото`);
    }
  }

  // Собираем будущие имена героев (смены через about[].name)
  const futureNames = [];
  for (const character of characters) {
    let currentName = character.name;
    for (const entry of character.about ?? []) {
      if (entry.name && entry.name !== currentName) {
        futureNames.push({
          id: character.id,
          orig: character.name,
          name: entry.name,
          from: entry.from,
          re: buildNamePattern(entry.name),
        });
        currentName = entry.name;
      }
    }
  }
  // Упоминания будущего имени в обычном тексте собираем в одно предупреждение
  // на героя, чтобы не плодить десятки строк (например, «Саурон» в 1 сезоне)
  const earlyNameHits = new Map();

  function checkHints(text, where) {
    const clean = stripMarkup(text);
    const seen = new Set();
    for (const pattern of HINT_PATTERNS) {
      pattern.lastIndex = 0;
      for (const match of clean.matchAll(pattern)) {
        const phrase = match[0].toLowerCase();
        if (seen.has(phrase)) continue;
        seen.add(phrase);
        warnings.push(`${where}: возможный намёк на будущее «${match[0]}»`);
      }
    }
  }

  function checkFutureNames(text, where, boundary, ownerId = null) {
    if (futureNames.length === 0) return;
    const clean = stripMarkup(text);
    const matches = [...text.matchAll(MENTION)];
    for (const fn of futureNames) {
      if (!isAfter(fn.from, boundary)) continue;
      // Прямая ссылка на героя под его будущим именем — точно спойлер
      let leakedInMention = false;
      for (const [, id, display] of matches) {
        if (id === fn.id && fn.re.test(display)) {
          errors.push(
            `${where}: «${fn.id}» назван будущим именем «${display}» раньше ${key(fn.from)}`,
          );
          leakedInMention = true;
        }
      }
      if (leakedInMention) continue;
      if (!fn.re.test(clean)) continue;
      if (ownerId === fn.id) {
        errors.push(
          `${where}: в описании героя упоминается его будущее имя «${fn.name}» раньше ${key(fn.from)}`,
        );
      } else {
        const hitKey = `${fn.id}|${fn.name}`;
        let bucket = earlyNameHits.get(hitKey);
        if (!bucket) {
          bucket = { fn, places: [] };
          earlyNameHits.set(hitKey, bucket);
        }
        bucket.places.push(where);
      }
    }
  }

  // Тексты описаний героев: намёки и утечка будущего имени
  for (const character of characters) {
    const name = `${character.id} (${character.name})`;
    for (const entry of character.about ?? []) {
      if (!entry.text) continue;
      const where = `${name}, описание с ${key(entry.from)}`;
      checkHints(entry.text, where);
      checkFutureNames(entry.text, where, entry.from, character.id);
    }
  }

  // Пометки к сезонам
  for (const note of data.seasonNotes ?? []) {
    if (note.text) checkHints(note.text, `сезон ${note.season}, пометка`);
  }

  // Упоминания героев в тексте
  function checkText(text, where, boundary) {
    const opened = (text.match(/\[\[/g) ?? []).length;
    const matches = [...text.matchAll(MENTION)];
    if (opened !== matches.length) {
      errors.push(`${where}: сломанная разметка [[…]]`);
    }
    for (const [, id] of matches) {
      const character = byId.get(id);
      if (!character) {
        errors.push(`${where}: нет героя «${id}»`);
      } else if (isAfter(character.about[0].from, boundary)) {
        // Ссылка не сработает (герой ещё «не появился»), а если описание
        // героя заведено позже по ошибке — это подсказка исправить его
        errors.push(`${where}: «${id}» упомянут раньше, чем появился (${key(character.about[0].from)})`);
      }
    }
    checkHints(text, where);
    checkFutureNames(text, where, boundary);
  }

  const seasons = data.seasons ?? [];
  let maxPrevSeasonAvg = 0;
  let maxPrevSeasonNum = 0;

  seasons.forEach((season, index) => {
    if (season.season !== index + 1) {
      warnings.push(`сезон ${season.season}: номера сезонов идут не подряд`);
    }
    const episodes = season.episodes ?? [];
    const lastEpisode = episodes.at(-1)?.episode ?? 1;
    const end = [season.season, lastEpisode];
    for (const field of ["short", "normal", "ending"]) {
      if (!season[field]) errors.push(`сезон ${season.season}: нет «${field}»`);
      else checkText(season[field], `сезон ${season.season}, ${field}`, end);
    }

    const lengths = [];
    episodes.forEach((episode, i) => {
      const at = [season.season, episode.episode];
      const where = `серия ${key(at)}`;
      if (episode.episode !== i + 1) warnings.push(`${where}: номера серий идут не подряд`);
      if (!episode.text) {
        errors.push(`${where}: нет текста`);
      } else {
        checkText(episode.text, where, at);
        const cleanLen = stripMarkup(episode.text).trim().length;
        lengths.push({ where, len: cleanLen });
        if (cleanLen < MIN_EPISODE_CHARS) {
          warnings.push(
            `${where}: слишком короткий текст (${cleanLen} знаков, нужно хотя бы ${MIN_EPISODE_CHARS})`,
          );
        } else if (cleanLen > MAX_EPISODE_CHARS) {
          warnings.push(`${where}: слишком длинный текст (${cleanLen} знаков)`);
        }
      }
      const remember = episode.remember ?? [];
      if (remember.length < 3 || remember.length > 6) {
        warnings.push(`${where}: в «Важно помнить» ${remember.length} пунктов (нужно 3–6)`);
      }
      remember.forEach((line) => checkText(line, `${where}, «Важно помнить»`, at));
    });

    // Контроль просадки объёма внутри сезона и между сезонами
    if (lengths.length >= 4) {
      const med = median(lengths.map((item) => item.len));
      for (const item of lengths) {
        if (item.len >= MIN_EPISODE_CHARS && item.len < med * 0.6 && item.len < 450) {
          warnings.push(
            `${item.where}: текст заметно короче остальных серий сезона (${item.len} знаков при медиане ${med})`,
          );
        }
      }
    }
    if (lengths.length >= 3) {
      const avg = Math.round(
        lengths.reduce((sum, item) => sum + item.len, 0) / lengths.length,
      );
      if (maxPrevSeasonAvg > 0 && avg < maxPrevSeasonAvg * 0.7) {
        warnings.push(
          `сезон ${season.season}: средний объём серий заметно просел (${avg} знаков против ${maxPrevSeasonAvg} в сезоне ${maxPrevSeasonNum})`,
        );
      }
      if (avg > maxPrevSeasonAvg) {
        maxPrevSeasonAvg = avg;
        maxPrevSeasonNum = season.season;
      }
    }
  });

  for (const { fn, places } of earlyNameHits.values()) {
    const unique = [...new Set(places)];
    const preview = unique.slice(0, 3).join(", ") + (unique.length > 3 ? "…" : "");
    warnings.push(
      `${fn.id} (${fn.orig}): будущее имя «${fn.name}» (с ${key(fn.from)}) встречается раньше (${unique.length}: ${preview}); проверь, что это не спойлер`,
    );
  }

  // Сквозные линии («Общая картина»)
  for (const thread of data.threads ?? []) {
    const label = `линия ${thread.id} (${thread.title})`;
    if (!thread.updates?.length) {
      errors.push(`${label}: нет ни одного обновления`);
      continue;
    }
    const lastUpdateFrom = thread.updates.at(-1).from;
    if (thread.closedFrom && !isAfter(thread.closedFrom, lastUpdateFrom)) {
      errors.push(
        `${label}: closedFrom (${key(thread.closedFrom)}) не позже последнего обновления (${key(lastUpdateFrom)})`,
      );
    }
    for (let i = 0; i < thread.updates.length; i++) {
      const update = thread.updates[i];
      if (i > 0 && !isAfter(update.from, thread.updates[i - 1].from)) {
        errors.push(`${label}: обновления не по порядку (${key(update.from)})`);
      }
      if (!update.text) {
        errors.push(`${label}: нет текста с ${key(update.from)}`);
      } else {
        checkText(update.text, `${label}, с ${key(update.from)}`, update.from);
      }
    }
  }

  // Герой, которого нигде не упомянули, — скорее всего, опечатка в id
  const allText = JSON.stringify([seasons, data.threads ?? []]);
  for (const character of characters) {
    if (!allText.includes(`[[${character.id}|`)) {
      warnings.push(`${character.id}: ни разу не упомянут в тексте`);
    }
  }

  const title = data.title ?? data.name ?? file;
  console.log(
    `${title}: героев ${characters.length}, сезонов ${seasons.length}, ошибок ${errors.length}, предупреждений ${warnings.length}`,
  );
  for (const line of errors) console.log(`  ✗ ${line}`);
  for (const line of warnings) console.log(`  · ${line}`);
  errorCount += errors.length;
  warningCount += warnings.length;
}

console.log(`\nВсего: ошибок ${errorCount}, предупреждений ${warningCount}`);
if (errorCount > 0) process.exitCode = 1;
