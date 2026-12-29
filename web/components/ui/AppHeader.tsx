"use client";

import type { ReactNode } from "react";
import { Button } from "./Button";

interface AppHeaderProps {
  title?: string;
  subtitle?: string;
  backLabel?: string;
  onBack?: () => void;
  rightSlot?: ReactNode;
  subBar?: ReactNode;
}

export function AppHeader({
  title,
  subtitle,
  backLabel,
  onBack,
  rightSlot,
  subBar,
}: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-white/8 bg-ink-900/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 md:px-10">
        <div className="flex min-w-0 items-center gap-3">
          {onBack && backLabel ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={onBack}
              leftIcon={
                <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M10 3.5L5.5 8 10 12.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              }
            >
              {backLabel}
            </Button>
          ) : (
            <div className="flex items-center gap-2">
              <span
                aria-hidden
                className="grid h-7 w-7 place-items-center rounded-lg border border-gold/30 bg-gold/12 text-xs font-semibold text-gold"
              >
                M
              </span>
              <span className="eyebrow font-semibold">MindMorph</span>
            </div>
          )}

          {title && (
            <div className="min-w-0 border-l border-white/10 pl-3">
              {subtitle && <p className="text-[10px] uppercase tracking-[0.18em] text-text-muted">{subtitle}</p>}
              <h1 className="truncate text-sm font-semibold text-text-strong sm:text-base">{title}</h1>
            </div>
          )}
        </div>

        {rightSlot && <div className="flex items-center gap-2.5">{rightSlot}</div>}
      </div>
      {subBar && (
        <div className="border-t border-white/6 bg-ink-900/60">
          <div className="mx-auto max-w-7xl px-4 py-2 sm:px-6 md:px-10">{subBar}</div>
        </div>
      )}
    </header>
  );
}
