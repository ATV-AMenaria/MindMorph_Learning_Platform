"use client";

import type { ReactNode } from "react";

type BannerTone = "error" | "warning" | "info" | "success";

const TONE_STYLES: Record<BannerTone, { border: string; bg: string; text: string; icon: string }> = {
  error: {
    border: "border-review/40",
    bg: "bg-review/10",
    text: "text-text-strong",
    icon: "⚠️",
  },
  warning: {
    border: "border-gold/40",
    bg: "bg-gold/8",
    text: "text-text-strong",
    icon: "🔒",
  },
  info: {
    border: "border-available/35",
    bg: "bg-available/10",
    text: "text-text-strong",
    icon: "ℹ️",
  },
  success: {
    border: "border-mastered/40",
    bg: "bg-mastered/10",
    text: "text-text-strong",
    icon: "✓",
  },
};

export function AlertBanner({
  tone = "info",
  title,
  children,
  actions,
  className = "",
  role = "alert",
}: {
  tone?: BannerTone;
  title?: string;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
  role?: "alert" | "status";
}) {
  const s = TONE_STYLES[tone];
  return (
    <div
      role={role}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${s.border} ${s.bg} ${s.text} ${className}`}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <span aria-hidden className="mt-0.5 shrink-0 text-sm">
          {s.icon}
        </span>
        <div className="min-w-0">
          {title && <p className="font-medium text-text-strong">{title}</p>}
          <div className="text-text">{children}</div>
        </div>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
