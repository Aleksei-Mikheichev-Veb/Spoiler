// Запрос на добавление пересказа с кнопки «Попросить пересказ».
// Отправляется в Telegram владельцу для сбора спроса.
// POST /api/recap-request  { titleId, name, year?, seasonsCount?, mark?, page? }
import { NextResponse } from "next/server";
import { sendTelegramMessage } from "@/lib/telegram";

const MAX_SHORT = 300;
const RATE_LIMIT = 5;
const RATE_WINDOW_MS = 60_000;
const DEDUP_WINDOW_MS = 10 * 60_000;

const recentByIp = new Map<string, number[]>();
const recentByTitle = new Map<string, number>();

function tooMany(ip: string): boolean {
  const now = Date.now();
  const times = (recentByIp.get(ip) ?? []).filter(
    (t) => now - t < RATE_WINDOW_MS,
  );
  times.push(now);
  recentByIp.set(ip, times);
  return times.length > RATE_LIMIT;
}

function isDuplicate(ip: string, titleId: number): boolean {
  const now = Date.now();
  const key = `${ip}:${titleId}`;
  const prev = recentByTitle.get(key);
  if (prev && now - prev < DEDUP_WINDOW_MS) return true;
  recentByTitle.set(key, now);
  return false;
}

function field(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0] ?? "local";
  if (tooMany(ip)) {
    return NextResponse.json(
      { error: "Слишком много запросов подряд, попробуйте через минуту" },
      { status: 429 },
    );
  }

  const body: Record<string, unknown> = await request.json().catch(() => ({}));
  const titleId =
    typeof body.titleId === "number" &&
    Number.isInteger(body.titleId) &&
    body.titleId > 0
      ? body.titleId
      : null;
  const name = field(body.name, MAX_SHORT);
  if (!titleId || !name) {
    return NextResponse.json(
      { error: "Не указан сериал" },
      { status: 400 },
    );
  }

  if (isDuplicate(ip, titleId)) {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  const year =
    typeof body.year === "number" && Number.isInteger(body.year)
      ? body.year
      : null;
  const seasonsCount =
    typeof body.seasonsCount === "number" &&
    Number.isInteger(body.seasonsCount) &&
    body.seasonsCount > 0
      ? body.seasonsCount
      : null;
  const mark = field(body.mark, 100);
  const page = field(body.page, MAX_SHORT);

  const titleLine = year ? `«${name}» (${year})` : `«${name}»`;
  const metaLine = [
    `ID: ${titleId}`,
    seasonsCount && `сезонов: ${seasonsCount}`,
    mark && `метка: ${mark}`,
  ]
    .filter(Boolean)
    .join(" · ");

  const message = [
    "🎬 Запрос пересказа",
    titleLine,
    `📍 ${metaLine}`,
    ...(page ? ["", page] : []),
  ].join("\n");

  const result = await sendTelegramMessage(
    message,
    "recap-request",
    "Отправка запросов пока не настроена",
  );
  if (!result.ok) {
    // Если отправка не удалась — разрешаем повторить попытку сразу
    recentByTitle.delete(`${ip}:${titleId}`);
    return NextResponse.json(
      { error: result.error },
      { status: result.status },
    );
  }

  return NextResponse.json({ ok: true });
}
