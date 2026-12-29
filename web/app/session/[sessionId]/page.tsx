"use client";

import dynamic from "next/dynamic";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AssessmentQuiz } from "@/components/AssessmentQuiz";
import { AssessmentResults } from "@/components/AssessmentResults";
import { GradeResult } from "@/components/GradeResult";
import { LessonPanel } from "@/components/LessonPanel";
import { LessonSkeleton } from "@/components/LessonSkeleton";
import { PracticeHistory } from "@/components/PracticeHistory";
import { RoadmapSchedule } from "@/components/RoadmapSchedule";
import { TutorChat } from "@/components/TutorChat";
import { EvidenceSources } from "@/components/EvidenceSources";
import { AppHeader } from "@/components/ui/AppHeader";
import { Button } from "@/components/ui/Button";
import { AlertBanner } from "@/components/ui/AlertBanner";
import { GraphSkeleton, SessionSkeleton } from "@/components/ui/Skeletons";
import { LockedError, api } from "@/lib/api";
import { completeNodeIds, incompletePrereqLabels, lockedNodeIds } from "@/lib/status";
import type { GradeResult as GradeResultT, SessionResponse } from "@/lib/types";
import { useUser } from "@/lib/useUser";
import { completeDraftAttempt, newRequestId } from "@/lib/useDraft";

const SkillGraph = dynamic(
  () => import("@/components/SkillGraph").then((m) => m.SkillGraph),
  { ssr: false, loading: () => <GraphSkeleton /> },
);

function scrollToElement(
  el: HTMLElement | null,
  block: ScrollLogicalPosition = "start",
  onlyIfOffscreen = false,
) {
  if (!el) return;
  if (onlyIfOffscreen) {
    const rect = el.getBoundingClientRect();
    const visible = rect.top >= 0 && rect.top <= window.innerHeight * 0.72;
    if (visible) return;
  }
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block });
}

function scrollToTop() {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
}

export default function SessionPage() {
  const { userId, ready } = useUser();
  const router = useRouter();
  const sessionId = String(useParams().sessionId);
  useEffect(() => {
    if (ready && !userId) router.replace("/");
  }, [ready, userId, router]);

  const qc = useQueryClient();
  const [lockMsg, setLockMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recoverableAttempt, setRecoverableAttempt] = useState<{ nodeId: string; attemptId: string } | null>(null);
  const [rewireFocusIds, setRewireFocusIds] = useState<string[] | undefined>(undefined);
  const [gradeOutcome, setGradeOutcome] = useState<
    { nodeId: string; result: GradeResultT; newNodeCount: number } | null
  >(null);
  const [liveMessage, setLiveMessage] = useState("");
  const [showResults, setShowResults] = useState(false);
  const [showBackToMap, setShowBackToMap] = useState(false);

  const mapSectionRef = useRef<HTMLElement>(null);
  const scheduleSectionRef = useRef<HTMLDivElement>(null);
  const lessonSectionRef = useRef<HTMLElement>(null);
  const historySectionRef = useRef<HTMLDivElement>(null);
  const statusBannerRef = useRef<HTMLDivElement>(null);
  const resultsSectionRef = useRef<HTMLElement>(null);
  const [lessonScrollTicket, setLessonScrollTicket] = useState(0);
  const [statusScrollTicket, setStatusScrollTicket] = useState(0);

  useEffect(() => {
    const onScroll = () => {
      setShowBackToMap(window.scrollY > 460);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (lessonScrollTicket === 0) return;
    const raf = requestAnimationFrame(() => scrollToElement(lessonSectionRef.current, "start"));
    return () => cancelAnimationFrame(raf);
  }, [lessonScrollTicket]);

  useEffect(() => {
    if (statusScrollTicket === 0) return;
    const raf = requestAnimationFrame(() => scrollToElement(statusBannerRef.current, "nearest", true));
    return () => cancelAnimationFrame(raf);
  }, [statusScrollTicket]);

  useEffect(() => {
    if (!showResults) return;
    const raf = requestAnimationFrame(() => scrollToElement(resultsSectionRef.current, "start"));
    return () => cancelAnimationFrame(raf);
  }, [showResults]);

  const key = ["session", userId, sessionId];

  const sessionQ = useQuery({
    queryKey: key,
    queryFn: () => api.getSession(userId!, sessionId),
    enabled: !!userId,
  });

  const writeBack = (res: SessionResponse) => qc.setQueryData(key, res);
  const practiceRequest = useRef<{ node: string; revision?: string; id: string } | null>(null);
  const practice = useMutation({
    mutationFn: (node: string) => {
      const revision = sessionQ.data?.learning_session.lessons[node]?.exercise?.revision;
      if (practiceRequest.current?.node !== node || practiceRequest.current.revision !== revision) {
        practiceRequest.current = { node, revision, id: newRequestId() };
      }
      return api.newPractice(userId!, sessionId, node, revision, practiceRequest.current.id);
    },
    onSuccess: (res) => {
      writeBack(res);
      practiceRequest.current = null;
      setRecoverableAttempt(null);
      setErrorMsg(null);
      setGradeOutcome(null);
      setLiveMessage("New practice ready. Your previous draft is available to restore.");
    },
    onError: (e) => setErrorMsg(e.message),
  });

  const open = useMutation({
    mutationFn: (nodeId: string) => api.openLesson(userId!, sessionId, nodeId),
    onSuccess: (res) => {
      writeBack(res);
      setErrorMsg(null);
      setGradeOutcome(null);
      setLiveMessage("Lesson ready.");
      requestAnimationFrame(() => scrollToElement(lessonSectionRef.current, "start", true));
    },
    onError: (e) => {
      if (e instanceof LockedError) setLockMsg(`Locked — first complete: ${e.pending.join(", ")}`);
      else setErrorMsg(e.message);
      setStatusScrollTicket((n) => n + 1);
    },
  });

  const grade = useMutation({
    mutationFn: ({ nodeId, solution, attemptId }: { nodeId: string; solution: string; attemptId: string }) =>
      api.grade(
        userId!,
        sessionId,
        nodeId,
        solution,
        sessionQ.data?.learning_session.lessons[nodeId]?.exercise?.revision,
        attemptId,
      ),
    onSuccess: (res, vars) => {
      writeBack(res);
      setErrorMsg(null);
      setRecoverableAttempt(null);
      const grew = res.new_node_ids?.length ?? 0;
      if (res.grade_result) {
        if (res.grade_result.status !== "pending") {
          completeDraftAttempt(
            `${userId}:session:${sessionId}:${vars.nodeId}`,
            sessionQ.data?.learning_session.lessons[vars.nodeId]?.exercise?.revision ?? "legacy",
          );
        }
        setGradeOutcome({
          nodeId: vars.nodeId,
          result: res.grade_result,
          newNodeCount: grew,
        });
      }
      if (grew > 0) {
        setRewireFocusIds(res.new_node_ids);
      } else {
        setRewireFocusIds(undefined);
        if (res.grade_result) {
          setLessonScrollTicket((n) => n + 1);
        }
      }
      if (res.grade_result?.harness_error) {
        setLiveMessage("Not graded — the auto-grading tests for this exercise are broken. Your progress is unchanged.");
      } else if (res.grade_result) {
        const score = res.grade_result.score == null ? null : Math.round(res.grade_result.score);
        setLiveMessage(
          `${score == null ? "Assessment returned no score" : `Graded: ${score}%.`}${
            grew ? ` ${grew} new prerequisite ${grew === 1 ? "skill" : "skills"} added to the map.` : ""
          }`,
        );
      }
    },
    onError: async (e, vars) => {
      setErrorMsg(e.message);
      try {
        const saved = await api.getAttempt(userId!, vars.attemptId);
        if (saved.status !== "pending" && !saved.applied) {
          setRecoverableAttempt({ nodeId: vars.nodeId, attemptId: vars.attemptId });
        }
      } catch {
        /* The original error and saved draft remain available for retry. */
      }
      setStatusScrollTicket((n) => n + 1);
    },
  });

  const recover = useMutation({
    mutationFn: ({ nodeId, attemptId }: { nodeId: string; attemptId: string }) =>
      api.applyAttempt(userId!, sessionId, nodeId, attemptId),
    onSuccess: (res, vars) => {
      writeBack(res);
      setRecoverableAttempt(null);
      setErrorMsg(null);
      const grew = res.new_node_ids?.length ?? 0;
      if (res.grade_result) {
        completeDraftAttempt(
          `${userId}:session:${sessionId}:${vars.nodeId}`,
          sessionQ.data?.learning_session.lessons[vars.nodeId]?.exercise?.revision ?? "legacy",
        );
        setGradeOutcome({ nodeId: vars.nodeId, result: res.grade_result, newNodeCount: grew });
      }
      if (grew > 0) {
        setRewireFocusIds(res.new_node_ids);
      } else {
        setRewireFocusIds(undefined);
        if (res.grade_result) {
          setLessonScrollTicket((n) => n + 1);
        }
      }
      setLiveMessage("Saved assessment recovered.");
    },
    onError: (e) => {
      setErrorMsg(e.message);
      setStatusScrollTicket((n) => n + 1);
    },
  });

  const assess = useMutation({
    mutationFn: ({ answers, action }: { answers?: number[]; action: "submit" | "skip" | "resume" }) =>
      api.gradeAssessment(userId!, sessionId, answers, action, sessionQ.data?.learning_session.assessment?.quiz_revision),
    onSuccess: (res) => {
      writeBack(res);
      if (res.learning_session.assessment?.results) {
        setShowResults(true);
      }
    },
    onError: (e) => setErrorMsg(e.message),
  });

  const flag = useMutation({
    mutationFn: (nodeId: string) => api.flagLesson(userId!, sessionId, nodeId),
    onSuccess: writeBack,
    onError: (e) => setErrorMsg(e.message),
  });

  const scheduleMut = useMutation({
    mutationFn: (payload: Parameters<typeof api.updateSchedule>[2]) =>
      api.updateSchedule(userId!, sessionId, payload),
    onSuccess: (res) => {
      writeBack(res);
      setErrorMsg(null);
      setLiveMessage("Study schedule updated.");
    },
    onError: (e) => setErrorMsg(e.message),
  });

  if (ready && !userId) return null;
  if (!ready || sessionQ.isLoading) {
    return (
      <div className="min-h-screen">
        <AppHeader backLabel="All paths" onBack={() => router.push("/")} title="Loading path…" />
        <SessionSkeleton />
      </div>
    );
  }
  if (sessionQ.isError || !sessionQ.data) {
    return (
      <div className="min-h-screen">
        <AppHeader backLabel="All paths" onBack={() => router.push("/")} title="Path unavailable" />
        <main className="mx-auto max-w-2xl px-6 py-16">
          <AlertBanner
            tone="error"
            title="Couldn’t load this path"
            actions={
              <Button variant="secondary" size="sm" onClick={() => void sessionQ.refetch()}>
                Retry
              </Button>
            }
          >
            The learning path could not be retrieved. Check your connection and try again.
          </AlertBanner>
        </main>
      </div>
    );
  }

  const session = sessionQ.data.learning_session;
  const total = session.skill_graph.nodes.length;
  const complete = completeNodeIds(session.skill_graph, session.node_state).size;
  const selected = session.selected_node;
  const pendingAssessment =
    !!session.assessment &&
    (session.assessment.status === "pending" || (!session.assessment.status && !session.assessment.submitted));

  const handleOpenNode = (nodeId: string, locked: boolean) => {
    setLockMsg(null);
    setErrorMsg(null);
    setRewireFocusIds(undefined);
    if (locked) {
      setLockMsg(
        `Locked — first complete: ${incompletePrereqLabels(session.skill_graph, session.node_state, nodeId).join(", ")}`,
      );
      setStatusScrollTicket((n) => n + 1);
      return;
    }
    setLiveMessage("Composing lesson…");
    setLessonScrollTicket((n) => n + 1);
    open.mutate(nodeId);
  };

  return (
    <div className="min-h-screen pb-24">
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {liveMessage}
      </div>

      <AppHeader
        backLabel="All paths"
        onBack={() => router.push("/")}
        subtitle="Learning Path"
        title={session.summary ?? "Your learning path"}
        rightSlot={
          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-ink-850 px-3.5 py-1.5">
            <span className="font-mono text-sm font-semibold text-mastered">
              {complete}
              <span className="text-text-muted">/{total}</span>
            </span>
            <span className="hidden text-[11px] uppercase tracking-wider text-text-muted sm:inline">
              complete
            </span>
          </div>
        }
        subBar={
          !pendingAssessment && !showResults ? (
            <nav aria-label="Workspace sections" className="flex flex-wrap items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => scrollToElement(mapSectionRef.current, "start")}>
                Skill Map
              </Button>
              {session.schedule && (
                <Button variant="ghost" size="sm" onClick={() => scrollToElement(scheduleSectionRef.current, "start")}>
                  Schedule
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => scrollToElement(lessonSectionRef.current, "start")}>
                {selected ? "Active Lesson" : "Lesson"}
              </Button>
              {selected && (
                <Button variant="ghost" size="sm" onClick={() => scrollToElement(historySectionRef.current, "start")}>
                  History
                </Button>
              )}
            </nav>
          ) : undefined
        }
      />

      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 md:px-10">
        {total > 0 && complete === total && (
          <AlertBanner
            tone="success"
            role="status"
            className="mb-5"
            actions={
              <Button variant="secondary" size="sm" onClick={() => router.push("/")}>
                Explore all paths →
              </Button>
            }
          >
            🎉 Path complete — all {total} {total === 1 ? "skill" : "skills"} mastered.
          </AlertBanner>
        )}

        {session.assessment?.submitted && session.assessment.results && !showResults && (
          <div className="mb-4">
            <Button variant="secondary" size="sm" onClick={() => setShowResults(true)}>
              Review assessment
            </Button>
          </div>
        )}

        {session.assessment?.status === "skipped" && (
          <AlertBanner
            tone="info"
            role="status"
            title="Diagnostic skipped"
            className="mb-5"
            actions={
              <Button
                variant="secondary"
                size="sm"
                loading={assess.isPending}
                onClick={() => assess.mutate({ action: "resume" })}
              >
                {assess.isPending ? "Resuming…" : "Take diagnostic now"}
              </Button>
            }
          >
            No diagnostic score was recorded. You can continue on the roadmap or take it now.
          </AlertBanner>
        )}

        {session.review_passed === false && (
          <ReviewCaveat
            notes={session.review_notes}
            storageKey={`mindmorph.reviewDismissed.${userId}.${sessionId}`}
          />
        )}
        <EvidenceSources evidence={session.grounding} />

        {pendingAssessment && session.assessment ? (
          <section className="mt-6">
            {errorMsg && <AlertBanner tone="error" className="mb-4">{errorMsg}</AlertBanner>}
            <AssessmentQuiz
              quiz={session.assessment.quiz}
              submitting={assess.isPending}
              onSubmit={(answers) => {
                setErrorMsg(null);
                assess.mutate({ answers, action: "submit" });
              }}
              onSkip={() => {
                setErrorMsg(null);
                assess.mutate({ action: "skip" });
              }}
            />
          </section>
        ) : showResults && session.assessment ? (
          <section ref={resultsSectionRef} className="mt-6 scroll-mt-24">
            <AssessmentResults
              assessment={session.assessment}
              onContinue={() => {
                setShowResults(false);
                requestAnimationFrame(() => scrollToTop());
              }}
            />
          </section>
        ) : (
          <>
            <section ref={mapSectionRef} className="mt-6 scroll-mt-28">
              <SkillGraph
                session={session}
                focusNodeIds={rewireFocusIds}
                onOpen={handleOpenNode}
              />
              <div ref={statusBannerRef} className="mt-3 space-y-2 scroll-mt-28">
                {lockMsg && <AlertBanner tone="warning">{lockMsg}</AlertBanner>}
                {errorMsg && (
                  <AlertBanner
                    tone="error"
                    actions={
                      <>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            void sessionQ.refetch();
                            setErrorMsg(null);
                          }}
                        >
                          Reload saved progress
                        </Button>
                        {recoverableAttempt && (
                          <Button
                            variant="primary"
                            size="sm"
                            loading={recover.isPending}
                            onClick={() => recover.mutate(recoverableAttempt)}
                          >
                            {recover.isPending ? "Recovering assessment…" : "Recover saved assessment"}
                          </Button>
                        )}
                      </>
                    }
                  >
                    {errorMsg}
                  </AlertBanner>
                )}
                {!errorMsg && recoverableAttempt && (
                  <Button
                    variant="primary"
                    size="sm"
                    loading={recover.isPending}
                    onClick={() => recover.mutate(recoverableAttempt)}
                  >
                    {recover.isPending ? "Recovering assessment…" : "Recover saved assessment"}
                  </Button>
                )}
                {open.isPending && (
                  <p className="flex items-center gap-2 text-sm text-text-muted">
                    <span className="lesson-skeleton-spinner" />
                    Composing lesson…
                  </p>
                )}
              </div>
            </section>

            <div ref={scheduleSectionRef} className="scroll-mt-28">
              <RoadmapSchedule
                session={session}
                updating={scheduleMut.isPending}
                onUpdateSchedule={(payload) => scheduleMut.mutate(payload)}
                onOpenNode={handleOpenNode}
              />
            </div>

            <section ref={lessonSectionRef} className="mt-8 scroll-mt-28">
              {open.isPending ? (
                <LessonSkeleton />
              ) : gradeOutcome && gradeOutcome.nodeId === selected ? (
                <GradedOutcome
                  outcome={gradeOutcome}
                  label={session.skill_graph.nodes.find((n) => n.id === gradeOutcome.nodeId)?.label}
                  locked={lockedNodeIds(session.skill_graph, session.node_state).has(gradeOutcome.nodeId)}
                  allComplete={total > 0 && complete === total}
                  weaknesses={session.node_state[gradeOutcome.nodeId]?.weaknesses ?? []}
                  onOpenExercise={() => handleOpenNode(gradeOutcome.nodeId, false)}
                  onExploreAll={() => router.push("/")}
                />
              ) : selected && session.lessons[selected] ? (
                <LessonPanel
                  key={`${selected}:${session.lessons[selected]?.exercise?.revision ?? "legacy"}`}
                  session={session}
                  nodeId={selected}
                  draftScope={`${userId}:session:${sessionId}:${selected}`}
                  runBasePath={`/sessions/${encodeURIComponent(userId!)}/${encodeURIComponent(sessionId)}/run?node_id=${encodeURIComponent(selected)}`}
                  grading={grade.isPending}
                  onGrade={(solution, attemptId) => grade.mutate({ nodeId: selected, solution, attemptId })}
                  onFlag={() => flag.mutate(selected)}
                  flagging={flag.isPending}
                  onNewPractice={() => practice.mutate(selected)}
                  preparingPractice={practice.isPending}
                />
              ) : (
                <div className="surface flex min-h-[160px] flex-col items-center justify-center gap-2 p-8 text-center text-text-muted">
                  <p className="text-sm font-medium text-text-strong">Ready to start?</p>
                  <p className="text-xs">Pick an unlocked skill on the map above to open its lesson and practice.</p>
                </div>
              )}
            </section>

            {selected && (
              <div ref={historySectionRef} className="scroll-mt-28">
                <PracticeHistory
                  key={selected}
                  events={session.events}
                  nodeId={selected}
                  label={session.skill_graph.nodes.find((node) => node.id === selected)?.label ?? selected}
                  exerciseHistory={session.lessons[selected]?.exercise?.history}
                />
              </div>
            )}

            <TutorChat
              userId={userId!}
              sessionId={sessionId}
              nodeId={selected ?? null}
              history={session.chat ?? []}
              sessionKey={key}
              contextLabel={
                selected ? session.skill_graph.nodes.find((n) => n.id === selected)?.label : undefined
              }
            />
          </>
        )}
      </main>

      {showBackToMap && !pendingAssessment && !showResults && (
        <div className="fixed bottom-6 left-6 z-30">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => scrollToElement(mapSectionRef.current, "start")}
            className="shadow-xl backdrop-blur-md"
          >
            ↑ Back to Map
          </Button>
        </div>
      )}
    </div>
  );
}

function ReviewCaveat({ notes, storageKey }: { notes?: string | null; storageKey: string }) {
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(storageKey) === "1") setDismissed(true);
    } catch {
      /* Browser storage unavailable; fall back to in-memory dismissal. */
    }
  }, [storageKey]);

  if (dismissed) return null;
  const reason = notes?.trim();

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(storageKey, "1");
    } catch {
      /* Keep in-memory dismissal when storage is unavailable. */
    }
  };

  return (
    <aside
      aria-label="Note about this path"
      className="mt-5 flex items-start gap-4 rounded-xl border-l-2 py-3 pl-4 pr-3"
      style={{ borderColor: "var(--color-gold-dim)", background: "oklch(80% 0.12 85 / 0.05)" }}
    >
      <div className="flex-1">
        <p className="eyebrow">Reviewer’s note</p>
        <p className="mt-1.5 text-sm text-text-muted">
          {reason
            ? `This path is usable as-is, but our reviewer flagged a possible gap: ${reason}`
            : "This path is usable as-is, but our reviewer flagged a possible gap in its coverage."}{" "}
          Worth a second look if something feels missing as you work through it.
        </p>
      </div>
      <Button variant="ghost" size="sm" onClick={dismiss} aria-label="Dismiss reviewer’s note">
        ✕
      </Button>
    </aside>
  );
}

function GradedOutcome({
  outcome,
  label,
  locked,
  allComplete,
  weaknesses,
  onOpenExercise,
  onExploreAll,
}: {
  outcome: { result: GradeResultT; newNodeCount: number };
  label?: string;
  locked: boolean;
  allComplete: boolean;
  weaknesses: string[];
  onOpenExercise: () => void;
  onExploreAll: () => void;
}) {
  const scored =
    !outcome.result.harness_error &&
    (outcome.result.status == null || outcome.result.status === "graded") &&
    outcome.result.score != null;
  const mastered = scored && outcome.result.mastery_eligible !== false && outcome.result.score! >= 80;

  return (
    <article className="surface p-7 md:p-10">
      <p className="eyebrow mb-4">
        {scored ? "Graded" : "Assessment feedback"}
        {label ? ` — ${label}` : ""}
      </p>

      <GradeResult result={outcome.result} />

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {!locked && (
          <Button variant="secondary" size="md" onClick={onOpenExercise}>
            Return to saved exercise
            {["pending", "retryable_error", "platform_error"].includes(outcome.result.status ?? "")
              ? " to retry"
              : ""}
          </Button>
        )}
        {mastered && allComplete && (
          <Button variant="primary" size="md" onClick={onExploreAll}>
            Explore all paths →
          </Button>
        )}
      </div>

      {weaknesses.length > 0 && (
        <div className="mt-6">
          <p className="text-sm text-text-muted">Gaps to work on:</p>
          <ul className="mt-2 list-disc pl-5 text-sm text-text">
            {weaknesses.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-6 border-t border-white/8 pt-5 text-sm text-text-muted">
        {!scored ? (
          <p>Your progress is unchanged. Return to your saved exercise to review your response or retry assessment.</p>
        ) : mastered && allComplete ? (
          <p className="font-medium text-mastered">
            🎉 Awesome work! You&apos;ve mastered this skill and completed the entire learning path.
          </p>
        ) : mastered ? (
          <p className="font-medium text-mastered">
            Awesome work! You&apos;ve mastered this skill. Pick the next available skill on the map to continue your path.
          </p>
        ) : locked ? (
          <p>
            This skill is locked until its prerequisites are complete
            {outcome.newNodeCount > 0
              ? ` — ${outcome.newNodeCount} new prerequisite ${
                  outcome.newNodeCount === 1 ? "skill was" : "skills were"
                } added to the map above.`
              : "."}{" "}
            Work through those first; reopening this skill will then give you a new lesson aimed at the gaps.
          </p>
        ) : (
          <p>
            Return to the saved exercise and use the feedback to improve your response.
            {outcome.newNodeCount > 0
              ? ` ${outcome.newNodeCount} new ${
                  outcome.newNodeCount === 1 ? "skill was" : "skills were"
                } added to the map.`
              : ""}
          </p>
        )}
      </div>
    </article>
  );
}
