// Отзыв с кнопки «Нашли ошибку?» — пересылаем его в Telegram владельцу.
// Токен бота и id чата хранятся только на сервере (переменные окружения).
// POST /api/feedback  { type, text, context, page }
import { NextResponse } from "next/server";
import { sendTelegramMessage } from "@/lib/telegram";

const MAX_TEXT = 2000;
const MAX_SHORT = 300;

// Защита от случайного спама: не больше 5 отзывов в минуту с одного адреса.
// Хранится в памяти сервера — для закрытого теста этого достаточно.
const RATE_LIMIT = 5;
const RATE_WINDOW_MS = 60_000;
const recent = new Map<string, number[]>();

function tooMany(ip: string): boolean {
  const now = Date.now();
  const times = (recent.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  times.push(now);
  recent.set(ip, times);
  return times.length > RATE_LIMIT;
}

function field(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0] ?? "local";
  if (tooMany(ip)) {
    return NextResponse.json(
      { error: "Слишком много отзывов подряд, попробуйте через минуту" },
      { status: 429 },
    );
  }

  const body: Record<string, unknown> = await request.json().catch(() => ({}));
  const text = field(body.text, MAX_TEXT);
  if (!text) {
    return NextResponse.json({ error: "Пустое сообщение" }, { status: 400 });
  }

  const rawMeta =
    body.meta && typeof body.meta === "object"
      ? (body.meta as Record<string, unknown>)
      : null;
  const titleId =
    typeof rawMeta?.titleId === "number"
      ? String(rawMeta.titleId)
      : field(rawMeta?.titleId, 40);
  const mark = field(rawMeta?.mark, 100);
  const metaLine = [
    titleId && `ID: ${titleId}`,
    mark && `метка: ${mark}`,
  ]
    .filter(Boolean)
    .join(" · ");

  const header = [
    `📝 ${field(body.type, MAX_SHORT) || "Отзыв"}`,
    field(body.context, MAX_SHORT),
    metaLine ? `📍 ${metaLine}` : "",
  ].filter(Boolean);
  const page = field(body.page, MAX_SHORT);
  const message = [...header, "", text, ...(page ? ["", page] : [])].join("\n");

  const result = await sendTelegramMessage(
    message,
    "feedback",
    "Отправка отзывов не настроена",
  );
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status },
    );
  }
  return NextResponse.json({ ok: true });
}
