// Собирает источники для пересказа в одну папку tmp/recaps/<id>/
// (папка не попадает в git):
//   kp.txt          — серии из ПоискКино: дата, название, описание
//   persons.json    — актёры сериала с ролями и фото
//   wiki.txt        — краткие описания серий из английской Википедии
//   plots.txt       — подробные статьи о сериях (раздел Plot), с --plots
//   cast.txt        — раздел Cast из Википедии
//
// Запуск:
//   npm run recap:fetch -- <id в Кинопоиске> --wiki "List of From episodes"
//   npm run recap:fetch -- 5024113 --wiki "Dark Matter (2024 TV series)" --series "Dark Matter" --plots
// --wiki можно указать несколько раз (например, по странице на сезон).
// --series — название сериала для поиска статей о сериях («X (Series episode)»).
// --skip-kp — не запрашивать ПоискКино (лимит 200 запросов в сутки).
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const id = Number(args.find((arg) => /^\d+$/.test(arg)));
const option = (name) =>
  args.flatMap((arg, index) => (arg === name ? [args[index + 1]] : []));
if (!id) {
  console.error('Укажите id сериала в Кинопоиске: npm run recap:fetch -- 5024113 --wiki "…"');
  process.exit(1);
}
const wikiPages = option("--wiki");
const series = option("--series")[0];
const withPlots = args.includes("--plots");
const out = path.join(process.cwd(), "tmp", "recaps", String(id));
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------- ПоискКино ----------
async function kp(pathname) {
  const key = process.env.POISKKINO_API_KEY;
  if (!key) throw new Error("Нет POISKKINO_API_KEY: запускайте через npm run recap:fetch");
  const res = await fetch("https://api.poiskkino.dev" + pathname, {
    headers: { "X-API-KEY": key },
  });
  if (!res.ok) throw new Error(`ПоискКино ответил ${res.status} на ${pathname}`);
  return res.json();
}

if (!args.includes("--skip-kp")) {
  const title = await kp(`/v1.5/movie/${id}`);
  const seasons = await kp(`/v1.5/season?movieId=${id}&limit=100`);
  const lines = [`${title.name} (${title.year}), ${title.type}`, title.description ?? "", ""];
  for (const season of seasons.docs.sort((a, b) => a.number - b.number)) {
    if (season.number < 1) continue;
    for (const episode of (season.episodes ?? []).sort((a, b) => a.number - b.number)) {
      lines.push(
        `S${season.number}E${episode.number} ${episode.airDate?.slice(0, 10) ?? "—"} ` +
          `${episode.name || episode.enName || ""} | ${episode.description ?? ""}`,
      );
    }
  }
  writeFileSync(path.join(out, "kp.txt"), lines.join("\n") + "\n");

  // Актёры с ролями: роль лежит в movies[].description
  const persons = [];
  for (let page = 1; ; page++) {
    const data = await kp(
      `/v1.4/person?movies.id=${id}&limit=250&page=${page}` +
        ["id", "name", "enName", "photo", "movies"].map((f) => `&selectFields=${f}`).join(""),
    );
    for (const person of data.docs) {
      const movie = (person.movies ?? []).find((item) => item.id === id);
      persons.push({
        id: person.id,
        name: person.name,
        enName: person.enName,
        photo: person.photo,
        role: movie?.description,
        profession: movie?.enProfession,
      });
    }
    if (page >= (data.pages ?? 1)) break;
  }
  writeFileSync(path.join(out, "persons.json"), JSON.stringify(persons, null, 1) + "\n");
  console.log(`ПоискКино: серий ${lines.length - 3}, актёров ${persons.length}`);
}

// ---------- Википедия ----------
async function wikitext(page) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const url =
      "https://en.wikipedia.org/w/api.php?action=parse&prop=wikitext&format=json&redirects&page=" +
      encodeURIComponent(page);
    const res = await fetch(url, { headers: { "User-Agent": "spoiler-recaps/1.0" } });
    if (res.status === 429) {
      await sleep(5000);
      continue;
    }
    const data = await res.json();
    return data.error ? null : { title: data.parse.title, text: data.parse.wikitext["*"] };
  }
  return null;
}

// Разметка Википедии → обычный текст
const clean = (text) =>
  text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref[^>]*\/>/g, "")
    .replace(/<ref[\s\S]*?<\/ref>/g, "")
    .replace(/\{\{(?:Start|End) date\|(\d+)\|(\d+)\|(\d+)[^}]*\}\}/g, (_, y, m, d) =>
      `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`,
    )
    .replace(/\{\{[^{}]*\}\}/g, "")
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/'{2,}/g, "")
    .replace(/<[^>]+>/g, "")
    .trim();

// Шаблоны {{Episode list}} вместе с сезоном: из названия страницы
// («… season 2») или из ближайшего заголовка выше («=== Season 2 …»)
function episodes(page, text) {
  const fromTitle = page.match(/season (\d+)/i)?.[1];
  const headings = [...text.matchAll(/^=+\s*(?:Season|Series) (\d+)/gim)];
  const result = [];
  for (const match of text.matchAll(/\{\{Episode list/gi)) {
    const start = match.index;
    const next = text.slice(start + 5).search(/\{\{Episode list|\n==/i);
    const body = text.slice(start, next < 0 ? undefined : start + 5 + next);
    const fields = {};
    for (const field of body.matchAll(/\|\s*(\w+)\s*=([\s\S]*?)(?=\n\s*\|\s*\w+\s*=|\n\}\})/g)) {
      fields[field[1]] = field[2].trim();
    }
    const heading = headings.filter((item) => item.index < start).at(-1)?.[1];
    // Ссылка на статью о серии: [[Статья|Название]] или [[Статья]]
    const link = fields.Title?.match(/\[\[([^|\]]+)/)?.[1];
    result.push({
      season: Number(fromTitle ?? heading ?? 1),
      episode: Number(clean(fields.EpisodeNumber2 ?? fields.EpisodeNumber ?? "0")),
      title: clean(fields.Title ?? ""),
      link,
      date: clean(fields.OriginalAirDate ?? ""),
      summary: clean(fields.ShortSummary ?? ""),
    });
  }
  return result;
}

if (wikiPages.length > 0) {
  const all = [];
  const cast = [];
  for (const page of wikiPages) {
    const data = await wikitext(page);
    if (!data) {
      console.log(`Википедия: страница «${page}» не найдена`);
      continue;
    }
    const found = episodes(data.title, data.text);
    console.log(`Википедия: «${data.title}» — серий ${found.length}`);
    all.push(...found);
    const castSection = data.text.match(/==\s*Cast[\s\S]*?(?=\n==[^=]|$)/i)?.[0];
    if (castSection) cast.push(`### ${data.title}\n${clean(castSection)}`);
    await sleep(1500);
  }
  writeFileSync(
    path.join(out, "wiki.txt"),
    all
      .map((e) => `S${e.season}E${e.episode} ${e.date} «${e.title}»\n${e.summary || "(описания нет)"}\n`)
      .join("\n"),
  );
  if (cast.length) writeFileSync(path.join(out, "cast.txt"), cast.join("\n\n") + "\n");

  // Подробные статьи о сериях. Не нашли под одним названием — пробуем
  // другие: «X (Series episode)», «X (Series)», «X»
  if (withPlots) {
    const plots = [];
    for (const item of all) {
      const variants = [
        item.link,
        series && `${item.title} (${series} episode)`,
        series && `${item.title} (${series})`,
        item.title,
      ].filter(Boolean);
      let plot = null;
      for (const variant of [...new Set(variants)]) {
        await sleep(2500);
        const data = await wikitext(variant);
        const section = data?.text.match(/==\s*Plot\s*==([\s\S]*?)(?=\n==[^=]|$)/i)?.[1];
        // Статья без Plot — скорее всего, однофамилец, а не наша серия
        if (section) {
          plot = `S${item.season}E${item.episode} «${item.title}» — ${data.title}\n${clean(section)}\n`;
          break;
        }
      }
      plots.push(plot ?? `S${item.season}E${item.episode} «${item.title}» — статьи нет\n`);
      console.log(`  ${plot ? "есть" : "нет "} S${item.season}E${item.episode} ${item.title}`);
    }
    writeFileSync(path.join(out, "plots.txt"), plots.join("\n"));
  }
}
console.log(`Готово: ${out}`);
