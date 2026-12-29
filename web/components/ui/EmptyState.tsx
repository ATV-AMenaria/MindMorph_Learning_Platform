"use client";

import type { ReactNode } from "react";

export function EmptyState({
  icon = "✦",
  title,
  description,
  action,
  className = "",
}: {
  icon?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`surface flex flex-col items-center justify-center px-6 py-10 text-center ${className}`}
    >
      <span
        aria-hidden
        className="mb-3 grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-ink-850 text-lg text-gold"
      >
        {icon}
      </span>
      <p className="text-sm font-medium text-text-strong">{title}</p>
      {description && <p className="mt-1 max-w-sm text-xs text-text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
