// Общие помощники для скриптов-сборщиков пересказов. Сборщик сериала
// лежит в tmp/recaps/<id>/build.mjs (не в git) и выглядит так:
//
//   import { recapBuilder } from "../../../scripts/recap-lib.mjs";
//   const { at, hero, save } = recapBuilder(5024113, "tmp/recaps/5024113/persons.json");
//   const characters = [
//     hero("jason", "Джейсон Дессен", "Joel Edgerton", "Физик из Чикаго", [
//       at(1, 1, "Профессор физики…"),
//       at(1, 8, "…", "Новое имя"),   // смена имени героя (поле name)
//     ]),
//   ];
//   save({ title: "Тёмная материя", sources: [...], characters, seasons });
//
// Тексты сезонов удобно держать в соседнем seasons.mjs.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export function recapBuilder(id, ...personFiles) {
  const persons = personFiles
    .filter((file) => existsSync(file))
    .flatMap((file) => {
      const data = JSON.parse(readFileSync(file, "utf8"));
      return Array.isArray(data) ? data : Object.values(data);
    });

  // Описание героя с серии [season, episode]; name — новое имя с этой серии
  const at = (season, episode, text, name) => ({
    from: [season, episode],
    text,
    ...(name ? { name } : {}),
  });

  // Актёр и фото по английскому имени актёра из persons.json.
  // Нет в ПоискКино — подписываем русским именем, фото не будет
  function cast(heroId, enName, fallbackName = enName) {
    const person = persons.find((item) => item.enName === enName);
    if (!person) {
      console.warn(`нет в ПоискКино: ${enName} (${heroId}) — без фото`);
      return { actor: fallbackName };
    }
    return {
      actor: person.name ?? fallbackName,
      ...(person.photo
        ? {
            photo: `/recaps/${id}/${heroId}.jpg`,
            photoSource: person.photo.replace(/\/orig$/, "/360"),
          }
        : {}),
    };
  }

  // Карточка героя. role — «кто это»: дописывается в начало каждого
  // описания, кроме первого, чтобы карточка была понятна сама по себе.
  // extra — дополнительные поля: portraits, faces, revealFrom, faceLabel, mergedInto, fallbackActor
  function hero(heroId, name, enName, role, about, extra = {}) {
    const { fallbackActor, ...fields } = extra;
    return {
      id: heroId,
      name,
      ...cast(heroId, enName, fallbackActor),
      ...fields,
      about: about.map((item, index) =>
        index > 0 && !item.text.startsWith(role)
          ? { ...item, text: `${role}. ${item.text}` }
          : item,
      ),
    };
  }

  // Лицо или портрет для faces/portraits с фото из ПоискКино
  const face = (heroId, suffix, enName, fields) => {
    const { actor, photo, photoSource } = cast(`${heroId}-${suffix}`, enName);
    return { ...fields, actor, ...(photo ? { photo, photoSource } : {}) };
  };

  function save({ title, sources, characters, seasons, ...rest }) {
    const file = path.join(process.cwd(), "data", "recaps", `${id}.json`);
    const recap = { titleId: id, title, sources, ...rest, characters, seasons };
    writeFileSync(file, JSON.stringify(recap, null, 2) + "\n");
    console.log(`Записано: ${file} — героев ${characters.length}, сезонов ${seasons.length}`);
  }

  return { at, hero, face, cast, save };
}
