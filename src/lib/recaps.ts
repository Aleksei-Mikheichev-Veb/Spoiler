// Пересказы сериалов. В прототипе лежат готовыми файлами в data/recaps,
// позже переедут в базу данных.
import "server-only";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export interface EpisodeRecap {
  episode: number;
  // Название части — у фильмов из киновселенной, где «серий» нет
  title?: string;
  text: string;
  // «Важно помнить» после этой серии: 3–6 коротких пунктов о том,
  // как обстоят дела к этому моменту
  remember?: string[];
}

export interface SeasonRecap {
  season: number;
  // 2–3 предложения
  short: string;
  // Несколько абзацев, разделённых пустой строкой
  normal: string;
  // Чем закончился сезон — главное перед следующим
  ending: string;
  episodes: EpisodeRecap[];
}

// Описание героя на определённый момент сериала.
// Действует с серии from и до следующего описания.
export interface CharacterSnapshot {
  from: [season: number, episode: number];
  text: string;
  // Новое имя героя с этой серии (Халбранд оказался Сауроном). Действует
  // и дальше, пока другое описание не сменит его снова
  name?: string;
  // Новая фракция/дом/сторона с этой серии (если герой сменил сторону
  // или его принадлежность была тайной). Действует и дальше
  group?: string;
}

export interface Portrait {
  from: [season: number, episode: number];
  actor: string;
  photo?: string;
  photoSource?: string;
}

// Одно из лиц героя, когда сюжет идёт в двух временах сразу (юная и
// взрослая версии в одних и тех же сериях). Лицо показываем с серии
// from — раньше оно может быть спойлером: например, выдать, что
// героиня доживёт до наших дней
export interface Face {
  // Подпись под фото: «1996», «наши дни»
  label: string;
  from: [season: number, episode: number];
  actor: string;
  photo?: string;
  photoSource?: string;
}

// Слияние карточки с другим героем после раскрытия тайной личности
// (например, «Тьма»: Незнакомец → Йонас в 1×10, Адам → Йонас во 2×5).
// До серии from карточка живёт отдельно; с серии from исчезает из списка
// персонажей, её лицо добавляется в карточку целевого героя, а старые
// ссылки [[id|…]] в тексте открывают объединённую карточку.
export interface MergedInto {
  id: string;
  from: [season: number, episode: number];
  // Подпись лица в объединённой карточке (если не задано — имя этой карточки)
  label?: string;
}

export interface Character {
  // В текстах пересказа упоминания размечены как [[id|словоформа]]
  // По первому имени героя (halbrand, а не sauron)
  id: string;
  // Имя, под которым героя знают с самого начала
  name: string;
  // Фракция, дом или сторона (для фильтрации и группировки в больших списках
  // персонажей, например 30+ героев). Может меняться по ходу сериала через about[].group
  group?: string;
  actor?: string;
  photo?: string;
  // Подпись собственного лица героя, когда в него вливаются другие карточки
  // (например, «2019» или «юный»). Если не задана — используется name
  faceLabel?: string;
  // С какой серии можно показывать фото и актёра. Нужно для тайных
  // злодеев: лицо и имя актёра выдают, кто убийца
  revealFrom?: [season: number, episode: number];
  // Смена актёра по ходу сериала (например, после скачка во времени
  // юную героиню играет другая актриса). Действует с серии from
  portraits?: Portrait[];
  // Несколько лиц одновременно (см. Face). Если задано, actor и photo
  // не используются
  faces?: Face[];
  // Слияние с другой карточкой после раскрытия тайной личности (см. MergedInto)
  mergedInto?: MergedInto;
  about: CharacterSnapshot[];
}

// Пометка к сезону. Например, у антологий («Фишер», «Фарго») новый
// сезон — отдельная история, и прошлые вспоминать не обязательно.
export interface SeasonNote {
  season: number;
  text: string;
}

// Состояние сквозной сюжетной линии / тайны / правила мира на момент серии from.
// Действует с серии from до следующего обновления (как CharacterSnapshot).
export interface ThreadUpdate {
  from: [season: number, episode: number];
  text: string;
  // Опционально: уточнённый заголовок линии после раскрытия
  title?: string;
}

export interface StoryThread {
  id: string;
  title: string;
  // С какой серии временная/сезонная линия считается закрытой и уходит из
  // актуальной «Общей картины» (на серии развязки ещё видна, дальше скрывается)
  closedFrom?: [season: number, episode: number];
  updates: ThreadUpdate[];
}

export interface Recap {
  titleId: number;
  sources: string[];
  seasonNotes?: SeasonNote[];
  // Заголовок блока сквозных линий (по умолчанию — «Общая картина»)
  threadsTitle?: string;
  threads?: StoryThread[];
  characters?: Character[];
  seasons: SeasonRecap[];
  // Имена, которые scripts/link-mentions.mjs не размечает сам: в сериале
  // есть двойники героя («Тёмная материя»: много Джейсонов), и без
  // разметки упоминается не он. Такие места размечаются только вручную
  noAutoLink?: string[];
}

// Сериалы, для которых пересказ уже готов
export async function listRecapIds(): Promise<number[]> {
  try {
    const files = await readdir(path.join(process.cwd(), "data", "recaps"));
    return files
      .filter((name) => name.endsWith(".json"))
      .map((name) => Number(name.replace(".json", "")))
      .filter((id) => Number.isInteger(id));
  } catch {
    return [];
  }
}

export async function getRecap(titleId: number): Promise<Recap | null> {
  const file = path.join(process.cwd(), "data", "recaps", `${titleId}.json`);
  try {
    return JSON.parse(await readFile(file, "utf8")) as Recap;
  } catch {
    // Пересказа для этого сериала пока нет
    return null;
  }
}
