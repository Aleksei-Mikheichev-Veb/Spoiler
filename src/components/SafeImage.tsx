"use client";

// Картинка с аккуратной заглушкой на случай, если адреса нет или загрузка
// сорвалась (битая ссылка, недоступный сервер, ошибка сети)
import Image from "next/image";
import { useState } from "react";

type Variant = "poster" | "person" | "logo";

export interface SafeImageProps {
  src?: string;
  alt?: string;
  sizes?: string;
  className?: string;
  priority?: boolean;
  variant?: Variant;
  // Своя заглушка вместо стандартной (например, инициалы героя или «?»)
  fallback?: React.ReactNode;
  // Для фиксированных картинок без fill (например, логотип 24×24)
  width?: number;
  height?: number;
}

function Placeholder({ variant }: { variant: Variant }) {
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-white/[0.08] to-white/[0.02] text-white/25"
    >
      {variant === "person" ? (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="aspect-square w-2/5 min-w-5 max-w-10"
        >
          <circle cx="12" cy="8.5" r="3.5" />
          <path d="M5 20a7 7 0 0 1 14 0" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="aspect-square w-2/5 min-w-4 max-w-9"
        >
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M7 4v16M17 4v16M3 8.5h4M3 15.5h4M17 8.5h4M17 15.5h4" />
        </svg>
      )}
    </div>
  );
}

export function SafeImage({
  src,
  alt = "",
  sizes,
  className,
  priority,
  variant = "poster",
  fallback,
  width,
  height,
}: SafeImageProps) {
  // Запоминаем именно сломанный адрес, чтобы при смене src снова попробовать загрузить
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = !src || failedSrc === src;

  if (failed) {
    if (fallback !== undefined) return <>{fallback}</>;
    if (variant === "logo") {
      return (
        <span
          aria-hidden="true"
          className={`inline-block shrink-0 bg-white/10 ${className ?? ""}`}
        />
      );
    }
    return <Placeholder variant={variant} />;
  }

  function handleRef(img: HTMLImageElement | null) {
    // Картинка могла упасть ещё до гидрации React, когда onError не успел сработать
    if (img && img.complete && img.naturalWidth === 0) {
      setFailedSrc(src!);
    }
  }

  const commonProps = {
    ref: handleRef,
    src,
    className,
    priority,
    onError: () => setFailedSrc(src),
  };

  if (width !== undefined && height !== undefined) {
    return <Image {...commonProps} alt={alt} width={width} height={height} />;
  }

  return <Image {...commonProps} alt={alt} fill sizes={sizes} />;
}
