"use client";

import dynamic from "next/dynamic";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { AssessmentNotice } from "@/components/AssessmentNotice";
import { EvidenceSources } from "@/components/EvidenceSources";
import { GradeResult } from "@/components/GradeResult";
import { MarkdownContent } from "@/components/MarkdownContent";
import { Sandbox } from "@/components/Sandbox";
import { AppHeader } from "@/components/ui/AppHeader";
import { Button } from "@/components/ui/Button";
import { AlertBanner } from "@/components/ui/AlertBanner";
import { EditorSkeleton, ExerciseSkeleton } from "@/components/ui/Skeletons";
import { api } from "@/lib/api";
import { useDraft, completeDraftAttempt } from "@/lib/useDraft";
import { useUser } from "@/lib/useUser";

const CodeEditor = dynamic(
  () => import("@/components/CodeEditor").then((m) => m.CodeEditor),
  { ssr: false, loading: () => <EditorSkeleton /> },
);

export default function StandaloneExercisePage() {
  const { userId, ready } = useUser();
  const router = useRouter();
  const exerciseId = String(useParams().exerciseId);
  const queryClient = useQueryClient();
  const queryKey = ["exercise", userId, exerciseId];
  const gradeResultRef = useRef<HTMLDivElement>(null);

  const exerciseQuery = useQuery({
    queryKey,
    queryFn: () => api.getExercise(userId!, exerciseId),
    enabled: !!userId,
  });
  const exercise = exerciseQuery.data;
  const revision = exercise?.revision ?? "legacy";
  const draft = useDraft(`${userId}:exercise:${exerciseId}`, revision);
  const grade = useMutation({
    mutationFn: () => api.gradeExercise(userId!, exerciseId, draft.value, exercise?.revision, draft.attemptId()),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKey, updated);
      queryClient.invalidateQueries({ queryKey: ["exercises", userId] });
      const status = updated.grade_result?.status;
      if (status !== "pending") completeDraftAttempt(`${userId}:exercise:${exerciseId}`, revision);
      requestAnimationFrame(() => {
        const el = gradeResultRef.current;
        if (!el) return;
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
      });
    },
  });

  useEffect(() => {
    if (ready && !userId) router.replace("/");
  }, [ready, userId, router]);

  if (ready && !userId) return null;
  if (!ready || !userId || exerciseQuery.isLoading) {
    return (
      <div className="min-h-screen">
        <AppHeader backLabel="Saved exercises" onBack={() => router.push("/")} title="Loading exercise…" />
        <ExerciseSkeleton />
      </div>
    );
  }
  if (exerciseQuery.isError || !exercise) {
    return (
      <div className="min-h-screen">
        <AppHeader backLabel="Saved exercises" onBack={() => router.push("/")} title="Exercise unavailable" />
        <main className="mx-auto max-w-2xl px-6 py-16">
          <AlertBanner
            tone="error"
            title="Could not load this exercise"
            actions={
              <Button variant="secondary" size="sm" onClick={() => void exerciseQuery.refetch()}>
                Retry
              </Button>
            }
          >
            Please check your connection and try again.
          </AlertBanner>
        </main>
      </div>
    );
  }

  const language = exercise.language ?? "plaintext";
  const isCoding = (exercise.format ?? "coding_challenge") === "coding_challenge";
  const result = grade.data?.grade_result ?? exercise.last_result;
  const runBasePath = `/exercises/${encodeURIComponent(userId)}/${encodeURIComponent(exerciseId)}/run`;

  return (
    <div className="min-h-screen pb-16">
      <AppHeader
        backLabel="Saved exercises"
        onBack={() => router.push("/")}
        subtitle="Standalone Exercise"
        title={isCoding ? `Coding Challenge · ${language}` : "Practice Exercise"}
      />

      <main className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 md:px-10">
        <div className="grid items-start gap-6 lg:grid-cols-12">
          <article className="surface min-w-0 overflow-hidden p-5 md:p-8 lg:col-span-5">
            <p className="eyebrow mb-4">Prompt</p>
            <MarkdownContent
              content={exercise.statement ?? "Exercise statement unavailable."}
              grounding={exercise.grounding}
            />
            <EvidenceSources evidence={exercise.grounding} />
            <AssessmentNotice exercise={exercise} />
          </article>

          <section className="surface min-w-0 p-5 md:p-8 lg:col-span-7">
            <p className="eyebrow mb-4">Your Workspace</p>
            {isCoding ? (
              <CodeEditor value={draft.value} onChange={draft.setValue} language={language} />
            ) : (
              <textarea
                aria-label="Your response"
                value={draft.value}
                onChange={(e) => draft.setValue(e.target.value)}
                placeholder="Your response or analysis…"
                className="accent-ring h-56 w-full rounded-xl border border-white/10 bg-ink-900 p-4 text-text-strong"
              />
            )}

            {draft.storageUnavailable && (
              <p role="status" className="mt-2 text-xs text-text-muted">
                Browser storage is unavailable. Keep this tab open to retain your draft.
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
                onClick={() => grade.mutate()}
                loading={grade.isPending}
                disabled={!draft.value.trim()}
              >
                {grade.isPending ? "Assessing…" : "Submit response"}
              </Button>
            </div>

            {grade.isError && (
              <AlertBanner
                tone="error"
                className="mt-4"
                actions={
                  <Button variant="secondary" size="sm" onClick={() => grade.mutate()}>
                    Retry
                  </Button>
                }
              >
                {grade.error.message} Your response is saved above.
              </AlertBanner>
            )}

            {result && (
              <div ref={gradeResultRef} className="scroll-mt-24">
                <GradeResult result={result} />
              </div>
            )}

            {isCoding && (
              <Sandbox
                language={language}
                solution={draft.value}
                basePath={runBasePath}
                revision={exercise.revision}
                profileId={exercise.execution_profile}
              />
            )}
          </section>
        </div>

        {exercise.history?.length ? (
          <section className="surface mt-8 p-5 md:p-6">
            <h2 className="font-semibold text-text-strong">Previous attempts</h2>
            <ol className="mt-3 space-y-3">
              {exercise.history.map((attempt, i) => (
                <li key={attempt.attempt_id ?? i} className="border-t border-white/10 pt-3">
                  <p className="text-sm text-text-muted">Attempt {i + 1}</p>
                  <GradeResult result={attempt} />
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </main>
    </div>
  );
}
