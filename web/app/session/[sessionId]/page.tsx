"use client";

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
import { SkillGraph } from "@/components/SkillGraph";
import { TutorChat } from "@/components/TutorChat";
import { EvidenceSources } from "@/components/EvidenceSources";
import { LockedError, api } from "@/lib/api";
import { completeNodeIds, incompletePrereqLabels, lockedNodeIds } from "@/lib/status";
import type { GradeResult as GradeResultT, SessionResponse } from "@/lib/types";
import { useUser } from "@/lib/useUser";
import { completeDraftAttempt, newRequestId } from "@/lib/useDraft";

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
  useEffect(() => { if (ready && !userId) router.replace("/"); }, [ready, userId, router]);
  const qc = useQueryClient();
  const [lockMsg, setLockMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recoverableAttempt, setRecoverableAttempt] = useState<{ nodeId: string; attemptId: string } | null>(null);
  // Only set when a grade response actually grew the graph — drives the SkillGraph camera cue so an
  // off-screen rewire (learner scrolled down at the editor) doesn't go unnoticed.
  const [rewireFocusIds, setRewireFocusIds] = useState<string[] | undefined>(undefined);
  // The grade the learner just got, held here rather than inside LessonPanel: a failing grade makes
  // the backend drop the cached lesson (so the next one targets the gaps), which unmounts the panel
  // and would take the score with it. Keyed by node so it can never render against another skill.
  const [gradeOutcome, setGradeOutcome] = useState<
    { nodeId: string; result: GradeResultT; newNodeCount: number } | null
  >(null);
  // Announced through a single polite live region below — the meaningful state changes a screen
  // reader user otherwise gets no signal for at all: lesson generation starting/finishing, a grade
  // coming back, and the graph growing new prerequisite nodes (all of which change the page's
  // structure without moving focus).
  const [liveMessage, setLiveMessage] = useState("");
  const [showResults, setShowResults] = useState(false);

  const lessonSectionRef = useRef<HTMLElement>(null);
  const statusBannerRef = useRef<HTMLDivElement>(null);
  const resultsSectionRef = useRef<HTMLElement>(null);
  const [lessonScrollTicket, setLessonScrollTicket] = useState(0);
  const [statusScrollTicket, setStatusScrollTicket] = useState(0);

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

  // Both mutations return the full, server-updated learning_session; write it straight into the
  // cache so the graph re-colors and any remedial node appears without a refetch.
  const writeBack = (res: SessionResponse) => qc.setQueryData(key, res);
  const practiceRequest = useRef<{ node: string; revision?: string; id: string } | null>(null);
  const practice = useMutation({
    mutationFn: (node: string) => {
      const revision = sessionQ.data?.learning_session.lessons[node]?.exercise?.revision;
      if (practiceRequest.current?.node !== node || practiceRequest.current.revision !== revision) practiceRequest.current = { node, revision, id: newRequestId() };
      return api.newPractice(userId!, sessionId, node, revision, practiceRequest.current.id);
    },
    onSuccess: res => { writeBack(res); practiceRequest.current = null; setRecoverableAttempt(null); setErrorMsg(null); setGradeOutcome(null); setLiveMessage("New practice ready. Your previous draft is available to restore."); },
    onError: e => setErrorMsg(e.message),
  });

  const open = useMutation({
    mutationFn: (nodeId: string) => api.openLesson(userId!, sessionId, nodeId),
    onSuccess: (res) => {
      writeBack(res);
      setErrorMsg(null);
      // A freshly opened lesson carries a different exercise, so the previous grade no longer applies.
      setGradeOutcome(null);
      setLiveMessage("Lesson ready.");
      requestAnimationFrame(() => scrollToElement(lessonSectionRef.current, "start", true));
    },
    onError: (e) => {
      if (e instanceof LockedError) setLockMsg(`Locked — first complete: ${e.pending.join(", ")}`);
      else setErrorMsg(e.message); // e.g. 503 generation rate-limited — show "try again", not a crash
      setStatusScrollTicket((n) => n + 1);
    },
  });

  const grade = useMutation({
    mutationFn: ({ nodeId, solution, attemptId }: { nodeId: string; solution: string; attemptId: string }) =>
      api.grade(userId!, sessionId, nodeId, solution, sessionQ.data?.learning_session.lessons[nodeId]?.exercise?.revision, attemptId),
    onSuccess: (res, vars) => {
      writeBack(res);
      setErrorMsg(null);
      setRecoverableAttempt(null);
      const grew = res.new_node_ids?.length ?? 0;
      if (res.grade_result) {
        if (res.grade_result.status !== "pending") {
          completeDraftAttempt(`${userId}:session:${sessionId}:${vars.nodeId}`, sessionQ.data?.learning_session.lessons[vars.nodeId]?.exercise?.revision ?? "legacy");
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
        if (saved.status !== "pending" && !saved.applied) setRecoverableAttempt({ nodeId: vars.nodeId, attemptId: vars.attemptId });
      } catch { /* The original error and saved draft remain available for retry. */ }
      setStatusScrollTicket((n) => n + 1);
    },
  });

  const recover = useMutation({
    mutationFn: ({ nodeId, attemptId }: { nodeId: string; attemptId: string }) => api.applyAttempt(userId!, sessionId, nodeId, attemptId),
    onSuccess: (res, vars) => {
      writeBack(res);
      setRecoverableAttempt(null);
      setErrorMsg(null);
      const grew = res.new_node_ids?.length ?? 0;
      if (res.grade_result) {
        completeDraftAttempt(`${userId}:session:${sessionId}:${vars.nodeId}`, sessionQ.data?.learning_session.lessons[vars.nodeId]?.exercise?.revision ?? "legacy");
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
    mutationFn: ({ answers, action }: { answers?: number[]; action: "submit" | "skip" | "resume" }) => api.gradeAssessment(userId!, sessionId, answers, action, sessionQ.data?.learning_session.assessment?.quiz_revision),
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

  if (ready && !userId) {
    return null;
  }
  if (!ready || sessionQ.isLoading) return <Center>Loading path…</Center>;
  if (sessionQ.isError || !sessionQ.data) return <Center>Couldn’t load this path.</Center>;

  const session = sessionQ.data.learning_session;
  const total = session.skill_graph.nodes.length;
  const complete = completeNodeIds(session.skill_graph, session.node_state).size;
  const selected = session.selected_node;
  const pendingAssessment = !!session.assessment && (session.assessment.status === "pending" || (!session.assessment.status && !session.assessment.submitted));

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
    <main className="mx-auto max-w-7xl px-6 py-10 pb-24 md:px-10">
      {/* Mounted once, always present with a stable id — content generation (lesson compose), grading,
          and graph growth (new prerequisite nodes) all change the page structurally with no focus
          move, so a screen reader user otherwise gets no signal any of it happened. `polite` so it
          never interrupts; kept terse, one line, replaced (not appended) so it never spams. */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {liveMessage}
      </div>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <button onClick={() => router.push("/")} className="text-sm text-text-muted hover:text-text">
            ← All paths
          </button>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-text-strong">
            {session.summary ?? "Your learning path"}
          </h1>
        </div>
        <div className="surface px-6 py-3 text-right">
          <p className="text-3xl font-semibold" style={{ color: "var(--color-mastered)" }}>
            {complete}
            <span className="text-text-muted">/{total}</span>
          </p>
          <p className="text-xs uppercase tracking-wider text-text-muted">skills complete</p>
        </div>
      </header>

      {total > 0 && complete === total && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-ink-850/70 px-5 py-3.5">
          <p className="text-sm font-medium" style={{ color: "var(--color-mastered)" }}>
            🎉 Path complete — all {total} {total === 1 ? "skill" : "skills"} mastered.
          </p>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="accent-ring rounded-lg border border-white/15 px-3.5 py-1.5 text-xs font-medium text-text-strong hover:border-white/30"
          >
            Explore all paths →
          </button>
        </div>
      )}

      {/* The Reviewer agent's verdict, surfaced. The pipeline serves a rejected graph anyway (the
          path is still completable), so the learner has to be told the plan may have a hole — but
          only when the verdict is explicitly false; null/absent means "no verdict", not "failed". */}
      {session.assessment?.submitted && session.assessment.results && !showResults && <button className="accent-ring mt-4 rounded-lg border px-4 py-2" onClick={() => setShowResults(true)}>Review assessment</button>}
      {session.assessment?.status === "skipped" && <div className="mt-5 rounded-xl border border-white/10 p-4"><p className="font-medium">Diagnostic skipped</p><p className="mt-1 text-sm text-text-muted">No diagnostic score was recorded. You can continue on the roadmap or take it now.</p><button className="accent-ring mt-3 rounded-lg border px-4 py-2 text-sm" disabled={assess.isPending} onClick={() => assess.mutate({ action: "resume" })}>{assess.isPending ? "Resuming…" : "Take diagnostic now"}</button></div>}
      {session.review_passed === false && <ReviewCaveat notes={session.review_notes} storageKey={`mindmorph.reviewDismissed.${userId}.${sessionId}`} />}
      <EvidenceSources evidence={session.grounding} />

      {pendingAssessment && session.assessment ? (
        <section className="mt-8">
          {errorMsg && (
            <p
              className="mb-3 rounded-lg border px-4 py-2 text-sm"
              style={{ color: "var(--color-review)", borderColor: "var(--color-review)" }}
            >
              ⚠️ {errorMsg}
            </p>
          )}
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
        <section ref={resultsSectionRef} className="mt-8 scroll-mt-6">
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
      {/* Stacked, full-width: the graph is the map up top; the lesson composes below it. */}
      <section className="mt-8">
        <SkillGraph
          session={session}
          focusNodeIds={rewireFocusIds}
          onOpen={handleOpenNode}
        />
        <div ref={statusBannerRef} className="scroll-mt-6">
          {lockMsg && (
            <p
              role="alert"
              className="mt-3 rounded-lg border px-4 py-2 text-sm"
              style={{ color: "var(--color-blocked)", borderColor: "var(--color-blocked)" }}
            >
              🔒 {lockMsg}
            </p>
          )}
          {errorMsg && (
            <p
              role="alert"
              className="mt-3 rounded-lg border px-4 py-2 text-sm"
              style={{ color: "var(--color-review)", borderColor: "var(--color-review)" }}
            >
              ⚠️ {errorMsg}
            </p>
          )}
          {errorMsg && <button className="accent-ring mt-2 rounded-lg border px-4 py-2" onClick={() => { void sessionQ.refetch(); setErrorMsg(null); }}>Reload saved progress</button>}
          {recoverableAttempt && <button className="accent-ring ml-2 mt-2 rounded-lg border px-4 py-2" disabled={recover.isPending} onClick={() => recover.mutate(recoverableAttempt)}>{recover.isPending ? "Recovering assessment…" : "Recover saved assessment"}</button>}
          {open.isPending && (
            <p className="mt-3 flex items-center gap-2 text-sm text-text-muted">
              <span className="lesson-skeleton-spinner" />
              Composing lesson…
            </p>
          )}
        </div>
      </section>

      <RoadmapSchedule
        session={session}
        updating={scheduleMut.isPending}
        onUpdateSchedule={(payload) => scheduleMut.mutate(payload)}
        onOpenNode={handleOpenNode}
      />

      <section ref={lessonSectionRef} className="mt-8 scroll-mt-6">
        {open.isPending ? (
          <LessonSkeleton />
        ) : gradeOutcome && gradeOutcome.nodeId === selected ? (
          // The grade just came back — show the result panel prominently.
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
          <div className="surface flex min-h-[160px] items-center justify-center p-8 text-center text-text-muted">
            Pick a skill on the graph to open its lesson.
          </div>
        )}
      </section>

      {selected && <PracticeHistory
        key={selected}
        events={session.events}
        nodeId={selected}
        label={session.skill_graph.nodes.find((node) => node.id === selected)?.label ?? selected}
        exerciseHistory={session.lessons[selected]?.exercise?.history}
      />}

      <TutorChat
        userId={userId!}
        sessionId={sessionId}
        nodeId={selected ?? null}
        history={session.chat ?? []}
        sessionKey={key}
        contextLabel={
          selected
            ? session.skill_graph.nodes.find((n) => n.id === selected)?.label
            : undefined
        }
      />
        </>
      )}
    </main>
  );
}

// An editor's note, not a failure state: a slim gold-edged strip under the header rather than a
// `.surface` card, so it reads as an annotation on the roadmap instead of competing with it.
// `<aside>` (complementary landmark), never role="alert" — nothing has *happened*, this is standing
// context present on load. `notes` is model-generated and untrusted, so it goes through JSX text
// interpolation only: no markdown, no dangerouslySetInnerHTML, nothing that could inject markup.
// Dismissal is in-memory (state lives here, so the page's early returns can't reorder hooks) — the
// note is slight enough that surviving a reload costs nothing.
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
      className="mt-6 flex items-start gap-4 rounded-lg border-l-2 py-3 pl-4 pr-3"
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
      <button
        onClick={dismiss}
        aria-label="Dismiss reviewer’s note"
        className="accent-ring rounded px-2 py-1 text-sm text-text-muted hover:text-text"
      >
        ✕
      </button>
    </aside>
  );
}

// Shown in place of the lesson panel after a grade is received, so the learner clearly sees what happened.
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
  const scored = !outcome.result.harness_error && (outcome.result.status == null || outcome.result.status === "graded") && outcome.result.score != null;
  const mastered = scored && outcome.result.mastery_eligible !== false && outcome.result.score! >= 80;

  return (
    <article className="surface p-7 md:p-10">
      <p className="eyebrow mb-4">
        {scored ? "Graded" : "Assessment feedback"}
        {label ? ` — ${label}` : ""}
      </p>

      <GradeResult result={outcome.result} />

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {!locked && (
          <button type="button" onClick={onOpenExercise} className="accent-ring rounded-lg border px-4 py-2 text-sm">
            Return to saved exercise{["pending", "retryable_error", "platform_error"].includes(outcome.result.status ?? "") ? " to retry" : ""}
          </button>
        )}
        {mastered && allComplete && (
          <button
            type="button"
            onClick={onExploreAll}
            className="accent-ring rounded-lg px-4 py-2 text-sm font-medium text-ink-900"
            style={{ background: "var(--color-gold)" }}
          >
            Explore all paths →
          </button>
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

      <div className="mt-6 border-t border-white/5 pt-5 text-sm text-text-muted">
        {!scored ? (
          <p>Your progress is unchanged. Return to your saved exercise to review your response or retry assessment.</p>
        ) : mastered && allComplete ? (
          <p className="font-medium" style={{ color: "var(--color-mastered)" }}>
            🎉 Awesome work! You&apos;ve mastered this skill and completed the entire learning path.
          </p>
        ) : mastered ? (
          <p className="font-medium" style={{ color: "var(--color-mastered)" }}>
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

function Center({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center px-6 text-text-muted">{children}</main>
  );
}
