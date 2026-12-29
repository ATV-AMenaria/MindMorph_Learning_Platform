"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { AssessmentNotice } from "@/components/AssessmentNotice";
import { GradeResult } from "./GradeResult";
import { MarkdownContent } from "./MarkdownContent";
import { Sandbox } from "./Sandbox";
import { EvidenceSources } from "./EvidenceSources";
import type { LearningSession } from "@/lib/types";
import { useDraft } from "@/lib/useDraft";
import { PracticeRecommendation } from "./PracticeRecommendation";
import { lockedNodeIds } from "@/lib/status";
import { Button } from "./ui/Button";
import { EditorSkeleton } from "./ui/Skeletons";

const CodeEditor = dynamic(
  () => import("./CodeEditor").then((m) => m.CodeEditor),
  { ssr: false, loading: () => <EditorSkeleton /> },
);

type ViewMode = "lesson" | "practice" | "split";

export function LessonPanel({
  session,
  nodeId,
  onGrade,
  draftScope,
  runBasePath,
  grading,
  onFlag,
  flagging,
  onNewPractice,
  preparingPractice,
}: {
  session: LearningSession;
  nodeId: string;
  onGrade: (solution: string, attemptId: string) => void;
  draftScope: string;
  runBasePath: string;
  grading: boolean;
  onFlag?: () => void;
  flagging?: boolean;
  onNewPractice?: () => void;
  preparingPractice?: boolean;
}) {
  // Default to "lesson" (stacked: Lesson on top, Practice below — nothing hidden).
  const [viewMode, setViewMode] = useState<ViewMode>("lesson");
  const [splitPercent, setSplitPercent] = useState<number>(50);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const lessonPaneRef = useRef<HTMLDivElement>(null);
  const practicePaneRef = useRef<HTMLElement>(null);

  const lesson = session.lessons[nodeId];
  const exercise = lesson?.exercise;
  const revision = exercise?.revision ?? "legacy";
  const draft = useDraft(draftScope, revision);

  if (!lesson) return null;
  const hasPractice = Boolean(exercise?.statement);
  const exerciseFormat = exercise?.format ?? "coding_challenge";
  const isCoding = exerciseFormat === "coding_challenge";
  const formatBadge =
    session.format_type === "A"
      ? "5m Boost"
      : session.format_type === "C"
      ? "2h Sprint"
      : "20m Builder";
  const dailyMinutes = session.schedule_config?.daily_minutes;
  const paceBadge = dailyMinutes
    ? dailyMinutes >= 60
      ? `${Number.isInteger(dailyMinutes / 60) ? dailyMinutes / 60 : (dailyMinutes / 60).toFixed(1)}h/day`
      : `${dailyMinutes}m/day`
    : null;
  const exerciseKindLabel =
    exerciseFormat === "coding_challenge"
      ? "Coding Challenge"
      : exerciseFormat === "case_study"
      ? "Case Study"
      : exerciseFormat === "written_analysis"
      ? "Written Analysis"
      : "Hands-On Task";
  const exerciseLanguage = exercise?.language ?? exercise?.grading_artifact?.language ?? "python";
  const nodeState = session.node_state[nodeId];
  const locked = lockedNodeIds(session.skill_graph, session.node_state).has(nodeId);
  const lastFeedback =
    exercise?.last_result ?? ((nodeState?.attempts ?? 0) > 0 ? (nodeState?.last_feedback ?? null) : null);
  const flagged = (session.events ?? []).some(
    (e) => e.stage === "content_flagged" && e.node_id === nodeId,
  );

  const scrollTarget = (el: HTMLElement | null) => {
    if (!el) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  };

  const handleSelectMode = (mode: ViewMode) => {
    setViewMode(mode);
    if (mode === "practice") {
      requestAnimationFrame(() => scrollTarget(practicePaneRef.current));
    } else if (mode === "lesson") {
      requestAnimationFrame(() => scrollTarget(lessonPaneRef.current));
    } else if (mode === "split") {
      requestAnimationFrame(() => scrollTarget(splitContainerRef.current));
    }
  };

  const startResize = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = splitContainerRef.current;
    if (!container) return;

    const onMove = (moveEvent: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const next = ((moveEvent.clientX - rect.left) / rect.width) * 100;
      setSplitPercent(Math.min(72, Math.max(28, Math.round(next))));
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const isSplit = hasPractice && viewMode === "split";

  const lessonBody = (
    <div
      ref={lessonPaneRef}
      className={
        isSplit
          ? "min-w-0 scroll-mt-28 lg:h-full lg:overflow-y-auto lg:pr-4"
          : "min-w-0 scroll-mt-28"
      }
    >
      {lesson.content ? (
        <MarkdownContent
          content={lesson.content}
          grounding={lesson.grounding}
        />
      ) : (
        <div className="prose prose-invert lesson-prose max-w-none">
          <p className="text-text-muted">Lesson content could not be generated.</p>
        </div>
      )}

      <EvidenceSources evidence={lesson.grounding} />

      {onFlag && (
        <div className="mt-6 flex items-center gap-3 border-t border-white/8 pt-5">
          {flagged ? (
            <p className="text-sm text-text-muted">Thanks — flagged for review.</p>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              onClick={onFlag}
              loading={flagging}
              className="border border-white/10"
            >
              {flagging ? "Sending…" : "👎 This lesson was off"}
            </Button>
          )}
        </div>
      )}
    </div>
  );

  const practiceBody = hasPractice && exercise?.statement && (
    <section
      ref={practicePaneRef}
      id="practice-section"
      className={`min-w-0 scroll-mt-28 rounded-2xl border border-progress/25 bg-ink-900/75 p-4 shadow-[0_0_0_1px_oklch(80%_0.13_80/0.08)] md:p-6 ${
        isSplit ? "lg:h-full lg:overflow-y-auto" : "mt-8"
      }`}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className="h-6 w-1 rounded-full"
            style={{ background: "var(--color-progress)" }}
            aria-hidden
          />
          <div>
            <p className="eyebrow" style={{ color: "var(--color-progress)" }}>
              Practice Challenge
            </p>
            <span className="mt-0.5 inline-block rounded-md border border-progress/25 bg-progress/10 px-2 py-0.5 font-mono text-[10px] font-medium text-progress">
              {exerciseKindLabel}
              {isCoding ? ` · ${exerciseLanguage}` : ""}
            </span>
          </div>
        </div>
        {onNewPractice && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onNewPractice}
            loading={preparingPractice}
            disabled={grading || locked}
          >
            {preparingPractice ? "Preparing…" : "New practice task"}
          </Button>
        )}
      </div>

      <div className="rounded-xl border border-white/8 bg-ink-850/70 p-4">
        <MarkdownContent
          content={exercise.statement}
          grounding={exercise.grounding ?? lesson.grounding}
          className="practice-prose"
        />
      </div>
      <EvidenceSources evidence={exercise.grounding ?? lesson.grounding} />
      <AssessmentNotice exercise={exercise} />
      {!locked && <PracticeRecommendation tracking={nodeState?.knowledge_tracking} />}

      <div className="mt-5">
        {isCoding ? (
          <CodeEditor value={draft.value} onChange={draft.setValue} language={exerciseLanguage} />
        ) : (
          <textarea
            value={draft.value}
            onChange={(e) => draft.setValue(e.target.value)}
            placeholder="Your solution, response, or analysis…"
            aria-label="Your response"
            className="accent-ring h-48 w-full rounded-xl border border-white/10 bg-ink-900 p-4 text-text-strong"
          />
        )}
      </div>

      {draft.storageUnavailable && (
        <p role="status" className="mt-2 text-xs text-text-muted">
          Browser storage is unavailable. Your draft is retained while this page remains open; keep this tab open until you submit.
        </p>
      )}
      {draft.previous && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-white/10 bg-ink-850/70 px-3 py-2 text-xs text-text-muted">
          <span>A previous exercise draft is saved.</span>
          <button type="button" className="font-medium text-gold underline" onClick={draft.restorePrevious}>
            Restore it
          </button>
          <button type="button" className="underline hover:text-text" onClick={draft.dismissPrevious}>
            Dismiss
          </button>
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          size="lg"
          onClick={() => onGrade(draft.value, draft.attemptId())}
          loading={grading}
          disabled={!draft.value.trim()}
        >
          {grading ? "Grading…" : "Grade my submission"}
        </Button>
      </div>

      {lastFeedback && <GradeResult result={lastFeedback} />}

      {isCoding && (
        <Sandbox
          language={exerciseLanguage}
          solution={draft.value}
          basePath={runBasePath}
          revision={exercise?.revision}
          profileId={exercise?.execution_profile}
        />
      )}
    </section>
  );

  return (
    <article className="surface min-w-0 overflow-hidden p-5 md:p-8">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/8 pb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <p className="eyebrow">Lesson &amp; Practice</p>
          <span className="rounded-full border border-gold/25 bg-gold/10 px-2.5 py-0.5 font-mono text-[11px] text-gold">
            {formatBadge}
          </span>
          {paceBadge && (
            <span className="rounded-full border border-white/10 bg-ink-900/60 px-2.5 py-0.5 font-mono text-[11px] text-text-muted">
              {paceBadge}
            </span>
          )}
          {hasPractice && (
            <span className="rounded-full border border-white/10 bg-ink-900/60 px-2.5 py-0.5 font-mono text-[11px] text-text-muted">
              80%+ to master
            </span>
          )}
        </div>

        {hasPractice && (
          <div className="flex flex-wrap items-center gap-2">
            {isSplit && (
              <span className="hidden font-mono text-[11px] text-text-muted lg:inline">
                {splitPercent}% / {100 - splitPercent}%
              </span>
            )}
            <div
              role="group"
              aria-label="Lesson layout mode"
              className="flex items-center gap-1 rounded-xl border border-white/10 bg-ink-900/60 p-1"
            >
              {(["lesson", "practice", "split"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => handleSelectMode(mode)}
                  className={`accent-ring rounded-lg px-3 py-1 text-xs font-medium capitalize transition-colors ${
                    mode === "split" ? "hidden lg:inline-flex" : "inline-flex"
                  } ${
                    viewMode === mode
                      ? "bg-gold text-ink-900"
                      : "text-text-muted hover:text-text-strong"
                  }`}
                >
                  {mode === "lesson" ? "Lesson" : mode === "practice" ? "Practice" : "Split"}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {isSplit ? (
        <div
          ref={splitContainerRef}
          className="scroll-mt-28 lg:flex lg:h-[calc(100vh-11.5rem)] lg:min-h-[560px] lg:items-stretch lg:gap-0"
        >
          <div className="min-w-0 lg:h-full" style={{ width: `${splitPercent}%` }}>
            {lessonBody}
          </div>

          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize lesson and practice panes"
            aria-valuemin={28}
            aria-valuemax={72}
            aria-valuenow={splitPercent}
            tabIndex={0}
            onMouseDown={startResize}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") setSplitPercent((p) => Math.max(28, p - 4));
              if (e.key === "ArrowRight") setSplitPercent((p) => Math.min(72, p + 4));
            }}
            className="accent-ring hidden lg:flex w-4 shrink-0 cursor-col-resize items-center justify-center group"
            title="Drag to resize panes"
          >
            <div className="h-14 w-1 rounded-full bg-white/15 transition-colors group-hover:bg-gold" />
          </div>

          <div className="min-w-0 lg:h-full lg:flex-1">
            {practiceBody}
          </div>
        </div>
      ) : (
        <div>
          {lessonBody}
          {practiceBody}
        </div>
      )}
    </article>
  );
}
