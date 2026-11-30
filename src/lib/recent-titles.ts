// История недавно открытых фильмов и сериалов (до 20 последних).
// Используется только из клиентских компонентов.
import { createLocalStore } from "@/lib/local-store";
import type { TitleInfo } from "@/lib/progress";

const MAX_RECENT = 20;

const recentStore = createLocalStore<TitleInfo[]>("spoiler:recent-titles", []);

export function useRecentTitles(): TitleInfo[] {
  return recentStore.use();
}

export function recordRecentTitle(title: TitleInfo) {
  const next = [
    title,
    ...recentStore.get().filter((item) => item.id !== title.id),
  ].slice(0, MAX_RECENT);
  recentStore.set(next);
}

export function removeRecentTitle(id: number) {
  recentStore.set(recentStore.get().filter((item) => item.id !== id));
}

export function clearRecentTitles() {
  recentStore.set([]);
}
