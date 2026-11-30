// Отправка служебных сообщений в Telegram владельцу (отзывы, запросы пересказов).
// Токен бота и id чата хранятся только на сервере (переменные окружения).
import "server-only";

export type TelegramResult =
  | { ok: true }
  | { ok: false; status: number; error: string };

export async function sendTelegramMessage(
  message: string,
  logPrefix: string,
  notConfiguredError = "Отправка сообщений не настроена",
): Promise<TelegramResult> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) {
    return { ok: false, status: 503, error: notConfiguredError };
  }

  // Связь сервера с Telegram бывает нестабильной: если соединение
  // не установилось, пробуем ещё раз (всего до трёх попыток)
  let res: Response | null = null;
  let lastCause = "нет ответа";
  for (let attempt = 1; attempt <= 3 && !res; attempt++) {
    try {
      res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Без parse_mode: отправляем текст как есть, без разметки
        body: JSON.stringify({ chat_id: chatId, text: message }),
        signal: AbortSignal.timeout(12_000),
      });
    } catch (error) {
      lastCause =
        (error as { cause?: { code?: string } }).cause?.code ??
        (error as Error).name;
      console.error(
        `${logPrefix}: нет связи с Telegram, попытка ${attempt}`,
        lastCause,
      );
    }
  }

  if (!res) {
    return {
      ok: false,
      status: 502,
      error: `Сервер не смог связаться с Telegram (${lastCause})`,
    };
  }

  if (!res.ok) {
    // Telegram ответил отказом — его описание подскажет причину
    const data = await res.json().catch(() => null);
    const reason = data?.description ?? `код ${res.status}`;
    console.error(`${logPrefix}: Telegram отказал`, reason);
    return {
      ok: false,
      status: 502,
      error: `Telegram не принял сообщение: ${reason}`,
    };
  }

  return { ok: true };
}
