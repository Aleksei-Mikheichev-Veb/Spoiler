"use client";

import { useEffect } from "react";
import type { TitleInfo } from "@/lib/progress";
import { recordRecentTitle } from "@/lib/recent-titles";

// Тихо запоминает открытый фильм или сериал в историю «Недавно открывали»
export function RecentTitleTracker({ title }: { title: TitleInfo }) {
  useEffect(() => {
    recordRecentTitle(title);
  }, [title.id, title.name, title.year, title.posterUrl, title.isSeries]);

  return null;
}
