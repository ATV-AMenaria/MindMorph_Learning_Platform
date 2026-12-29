"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "./ui/Button";

export type FormatType = "A" | "B" | "C";

interface StudySettingsPopoverProps {
  formatType: FormatType;
  onChangeFormat: (next: FormatType) => void;
  dailyMinutes: number;
  onChangeDailyMinutes: (next: number) => void;
  targetDate: string;
  onChangeTargetDate: (next: string) => void;
}

const DEPTH_OPTIONS: Array<{
  value: FormatType;
  name: string;
  duration: string;
  why: string;
}> = [
  {
    value: "A",
    name: "Boost",
    duration: "5 min",
    why: "Best for quick concept refreshers, high-level intuition, or scanning unfamiliar topics fast.",
  },
  {
    value: "B",
    name: "Builder",
    duration: "20 min",
    why: "Balanced lesson with core mechanics, worked examples, and moderate practice for steady daily progress.",
  },
  {
    value: "C",
    name: "Sprint",
    duration: "2 hours",
    why: "Deep-dive mastery covering edge cases, architecture tradeoffs, and thorough hands-on practice. Recommended for serious skill building.",
  },
];

const PACE_OPTIONS: Array<{ minutes: number; label: string }> = [
  { minutes: 30, label: "30m" },
  { minutes: 60, label: "1h" },
  { minutes: 90, label: "1.5h" },
  { minutes: 120, label: "2h" },
  { minutes: 180, label: "3h" },
  { minutes: 240, label: "4h" },
  { minutes: 300, label: "5h" },
];

function formatPaceLabel(minutes: number): string {
  if (minutes < 60) return `${minutes}m/day`;
  const hrs = minutes / 60;
  return Number.isInteger(hrs) ? `${hrs}h/day` : `${hrs.toFixed(1)}h/day`;
}

export function StudySettingsPopover({
  formatType,
  onChangeFormat,
  dailyMinutes,
  onChangeDailyMinutes,
  targetDate,
  onChangeTargetDate,
}: StudySettingsPopoverProps) {
  const [open, setOpen] = useState(false);
  const [hoveredInfo, setHoveredInfo] = useState<FormatType | "pace" | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const activeDepth = DEPTH_OPTIONS.find((d) => d.value === formatType) ?? DEPTH_OPTIONS[2];

  return (
    <div ref={rootRef} className="relative mt-4 inline-block">
      <button
        type="button"
        aria-expanded={open}
        aria-label="Study settings"
        onClick={() => setOpen((prev) => !prev)}
        className="accent-ring inline-flex flex-wrap items-center gap-2.5 rounded-xl border border-white/12 bg-ink-900/75 px-3.5 py-2 text-xs text-text transition-colors hover:border-gold/40 hover:text-text-strong"
      >
        <span aria-hidden className="text-gold">⚙</span>
        <span className="font-medium text-text-strong">Study Settings</span>
        <span className="text-white/20">·</span>
        <span className="rounded-md bg-gold/12 px-2 py-0.5 font-mono text-[11px] font-medium text-gold">
          {activeDepth.duration} {activeDepth.name}
        </span>
        <span className="rounded-md bg-white/6 px-2 py-0.5 font-mono text-[11px] text-text-strong">
          {formatPaceLabel(dailyMinutes)}
        </span>
        {targetDate && (
          <span className="rounded-md bg-mastered/12 px-2 py-0.5 font-mono text-[11px] text-mastered">
            Target {targetDate}
          </span>
        )}
        <svg
          className={`h-3.5 w-3.5 text-text-muted transition-transform ${open ? "rotate-180" : ""}`}
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden
        >
          <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Customize study depth, daily pace, and target date"
          className="surface animate-fade-in absolute left-0 z-40 mt-2 w-[min(92vw,440px)] border border-white/12 p-5 shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/8 pb-3">
            <div>
              <p className="text-sm font-semibold text-text-strong">Customize Study Settings</p>
              <p className="text-xs text-text-muted">Tailors lesson depth and your daily schedule.</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)} aria-label="Close study settings">
              Done
            </Button>
          </div>

          {/* 1. Lesson Depth with hoverable info icons */}
          <div className="mt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-muted">
              Lesson Depth
            </p>
            <div className="grid grid-cols-3 gap-2">
              {DEPTH_OPTIONS.map((opt) => {
                const selected = formatType === opt.value;
                return (
                  <div key={opt.value} className="relative">
                    <div
                      onClick={() => onChangeFormat(opt.value)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onChangeFormat(opt.value);
                        }
                      }}
                      className={`accent-ring flex cursor-pointer flex-col justify-between rounded-xl border p-3 transition-all ${
                        selected
                          ? "border-gold bg-gold/12 text-text-strong shadow-[0_0_0_1px_oklch(80%_0.12_85/0.35)]"
                          : "border-white/10 bg-ink-900/55 text-text hover:border-white/25"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold">{opt.name}</span>
                        <button
                          type="button"
                          aria-label={`Why choose ${opt.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setHoveredInfo(hoveredInfo === opt.value ? null : opt.value);
                          }}
                          onMouseEnter={() => setHoveredInfo(opt.value)}
                          onMouseLeave={() => setHoveredInfo(null)}
                          onFocus={() => setHoveredInfo(opt.value)}
                          onBlur={() => setHoveredInfo(null)}
                          className="accent-ring grid h-4 w-4 shrink-0 place-items-center rounded-full border border-white/20 text-[10px] font-mono text-text-muted hover:border-gold hover:text-gold"
                        >
                          i
                        </button>
                      </div>
                      <span className={`mt-1.5 font-mono text-[11px] ${selected ? "text-gold" : "text-text-muted"}`}>
                        {opt.duration}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {hoveredInfo && hoveredInfo !== "pace" && (
              <div
                role="tooltip"
                className="mt-2.5 rounded-lg border border-gold/25 bg-ink-900/90 px-3 py-2 text-xs leading-relaxed text-text animate-fade-in"
              >
                <span className="font-semibold text-gold">
                  {DEPTH_OPTIONS.find((d) => d.value === hoveredInfo)?.name}:{" "}
                </span>
                {DEPTH_OPTIONS.find((d) => d.value === hoveredInfo)?.why}
              </div>
            )}
          </div>

          {/* 2. Daily Pace (30m to 5h, default 2h) */}
          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Daily Pace
                </p>
                <button
                  type="button"
                  aria-label="About daily pace"
                  onMouseEnter={() => setHoveredInfo("pace")}
                  onMouseLeave={() => setHoveredInfo(null)}
                  onFocus={() => setHoveredInfo("pace")}
                  onBlur={() => setHoveredInfo(null)}
                  onClick={() => setHoveredInfo(hoveredInfo === "pace" ? null : "pace")}
                  className="accent-ring grid h-4 w-4 place-items-center rounded-full border border-white/20 text-[10px] font-mono text-text-muted hover:border-gold hover:text-gold"
                >
                  i
                </button>
              </div>
              <span className="font-mono text-xs font-medium text-gold">
                {formatPaceLabel(dailyMinutes)}
              </span>
            </div>

            <div className="grid grid-cols-7 gap-1.5" role="group" aria-label="Daily study minutes">
              {PACE_OPTIONS.map((p) => {
                const active = dailyMinutes === p.minutes;
                return (
                  <button
                    key={p.minutes}
                    type="button"
                    onClick={() => onChangeDailyMinutes(p.minutes)}
                    className={`accent-ring rounded-lg border py-1.5 font-mono text-xs font-medium transition-all ${
                      active
                        ? "border-gold bg-gold text-ink-900"
                        : "border-white/10 bg-ink-900/55 text-text-muted hover:border-white/25 hover:text-text-strong"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            {hoveredInfo === "pace" && (
              <div
                role="tooltip"
                className="mt-2 rounded-lg border border-gold/25 bg-ink-900/90 px-3 py-2 text-xs leading-relaxed text-text animate-fade-in"
              >
                Sets how much study &amp; practice time is scheduled per day (30 min to 5 hours). You can also adjust this anytime inside your roadmap.
              </div>
            )}
          </div>

          {/* 3. Target Completion Date */}
          <div className="mt-5 border-t border-white/8 pt-4">
            <label className="block text-xs font-semibold uppercase tracking-wider text-text-muted">
              Target Completion Date <span className="font-normal normal-case">(optional)</span>
            </label>
            <div className="mt-2 flex items-center gap-2">
              <input
                type="date"
                aria-label="Target completion date"
                value={targetDate}
                onChange={(e) => onChangeTargetDate(e.target.value)}
                className="accent-ring flex-1 rounded-xl border border-white/12 bg-ink-900/75 px-3 py-2 text-xs font-medium text-text-strong"
              />
              {targetDate && (
                <Button variant="secondary" size="sm" onClick={() => onChangeTargetDate("")}>
                  Clear date
                </Button>
              )}
            </div>
            <p className="mt-1.5 text-[11px] text-text-muted">
              If set, the scheduler balances your daily units to finish by this date.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
