"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useUser } from "@/lib/useUser";
import { KnowledgeUpload } from "@/components/KnowledgeUpload";
import { FollowUpModal } from "@/components/FollowUpModal";
import { PathSummaryModal } from "@/components/PathSummaryModal";
import { EvidenceSources } from "@/components/EvidenceSources";
import { MarkdownContent } from "@/components/MarkdownContent";
import { AppHeader } from "@/components/ui/AppHeader";
import { Button } from "@/components/ui/Button";
import { AlertBanner } from "@/components/ui/AlertBanner";
import { EmptyState } from "@/components/ui/EmptyState";
import { DashboardSkeleton, PipelineProgress } from "@/components/ui/Skeletons";
import { StudySettingsPopover } from "@/components/StudySettingsPopover";
import type { FollowUpQuestion, LearningSession, StartSessionResponse } from "@/lib/types";
import { newRequestId } from "@/lib/useDraft";
import type { AuthSession } from "@/lib/auth";

export default function HomePage() {
  const { userId, email, ready, signIn, signOut } = useUser();
  if (!ready) {
    return (
      <div className="min-h-screen">
        <AppHeader />
        <DashboardSkeleton />
      </div>
    );
  }
  if (!userId) return <LoginGate onSignIn={signIn} />;
  return <Dashboard userId={userId} email={email ?? userId} onSignOut={signOut} />;
}

function LoginGate({ onSignIn }: { onSignIn: (session: AuthSession) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [registering, setRegistering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (busy) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Enter a valid email address.");
      return;
    }
    if (!password.trim()) {
      setError("Enter a password.");
      return;
    }
    if (registering && password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = registering
        ? await api.register(trimmedEmail, password)
        : await api.login(trimmedEmail, password);
      onSignIn({ accessToken: result.access_token, userId: result.user_id, email: result.email });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Sign-in failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl items-center px-6 py-12">
      <div className="grid w-full items-center gap-12 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-gold/25 bg-gold/10 px-3 py-1">
            <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden />
            <span className="eyebrow">Adaptive Learning Studio</span>
          </div>
          <h1 className="max-w-2xl text-3xl font-semibold leading-[1.1] tracking-tight text-text-strong sm:text-4xl lg:text-5xl">
            Click a skill. Learn it.{" "}
            <span className="text-gold">Prove it.</span>
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-text-muted sm:text-base">
            MindMorph maps what you want to learn into a prerequisite skill graph, adapts the path
            to how you actually perform, and pairs every concept with hands-on practice.
          </p>
          <div className="mt-8 grid max-w-xl grid-cols-3 gap-3 text-left">
            <div className="rounded-xl border border-white/8 bg-ink-850/70 p-3.5">
              <p className="font-mono text-xs text-gold">01 · MAP</p>
              <p className="mt-1 text-xs text-text-muted">Multi-agent skill dependency graph</p>
            </div>
            <div className="rounded-xl border border-white/8 bg-ink-850/70 p-3.5">
              <p className="font-mono text-xs text-mastered">02 · PRACTICE</p>
              <p className="mt-1 text-xs text-text-muted">Live sandbox &amp; rubric grading</p>
            </div>
            <div className="rounded-xl border border-white/8 bg-ink-850/70 p-3.5">
              <p className="font-mono text-xs text-available">03 · ADAPT</p>
              <p className="mt-1 text-xs text-text-muted">Dynamic remediation on gaps</p>
            </div>
          </div>
        </div>

        <div className="surface p-6 sm:p-8 lg:col-span-5">
          <h2 className="text-xl font-semibold text-text-strong">
            {registering ? "Create your account" : "Welcome back"}
          </h2>
          <p className="mt-1 text-sm text-text-muted">
            {registering
              ? "Start tracking your personalized skill maps."
              : "Sign in to continue your learning paths."}
          </p>
          <form
            className="mt-6 flex flex-col gap-3.5"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div>
              <label htmlFor="auth-email" className="mb-1.5 block text-xs font-medium text-text-muted">
                Email
              </label>
              <input
                id="auth-email"
                name="email"
                type="email"
                required
                autoComplete="email"
                placeholder="you@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-label="Email"
                className="accent-ring w-full rounded-xl border border-white/10 bg-ink-900/70 px-4 py-3 text-sm text-text-strong placeholder:text-text-muted/60"
              />
            </div>
            <div>
              <label htmlFor="auth-password" className="mb-1.5 block text-xs font-medium text-text-muted">
                Password
              </label>
              <input
                id="auth-password"
                name="password"
                type="password"
                required
                minLength={registering ? 8 : 1}
                autoComplete={registering ? "new-password" : "current-password"}
                placeholder={registering ? "Password (at least 8 characters)" : "Password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-label="Password"
                className="accent-ring w-full rounded-xl border border-white/10 bg-ink-900/70 px-4 py-3 text-sm text-text-strong placeholder:text-text-muted/60"
              />
            </div>
            {error && (
              <AlertBanner tone="error" className="py-2.5 text-xs">
                {error}
              </AlertBanner>
            )}
            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={busy}
              className="mt-1 w-full"
            >
              {busy ? "Please wait…" : registering ? "Create account" : "Sign in"}
            </Button>
          </form>
          <div className="mt-5 border-t border-white/8 pt-4 text-center">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => {
                setRegistering(!registering);
                setError(null);
              }}
            >
              {registering ? "Use an existing account" : "Create an account"}
            </Button>
          </div>
        </div>
      </div>
    </main>
  );
}

function Dashboard({ userId, email, onSignOut }: { userId: string; email: string; onSignOut: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [stageLabel, setStageLabel] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createNotice, setCreateNotice] = useState<string | null>(null);
  const [followUpQuestions, setFollowUpQuestions] = useState<FollowUpQuestion[]>([]);
  const [detectedLanguage, setDetectedLanguage] = useState<string | null>(null);
  const [detectedDomain, setDetectedDomain] = useState<string>("Learning");
  const [showFollowUp, setShowFollowUp] = useState(false);
  const [followUpFailed, setFollowUpFailed] = useState(false);
  const [directResponse, setDirectResponse] = useState<StartSessionResponse | null>(null);
  const directResponseRef = useRef<HTMLElement>(null);
  const [showSummary, setShowSummary] = useState(false);
  const [summarySession, setSummarySession] = useState<LearningSession | null>(null);
  const [summarySessionId, setSummarySessionId] = useState<string | null>(null);
  const [dailyMinutes, setDailyMinutes] = useState<number>(120);
  const [formatType, setFormatType] = useState<"A" | "B" | "C">("C");
  const [targetDate, setTargetDate] = useState<string>("");

  type PendingCreate = {
    query: string;
    answers: Record<string, string>;
    requestId: string;
    language: string | null;
    domain: string;
    dailyMinutes: number;
    formatType: "A" | "B" | "C";
    targetDate: string;
  };
  const [pendingCreate, setPendingCreate] = useState<PendingCreate | null>(null);

  const sessions = useQuery({
    queryKey: ["sessions", userId],
    queryFn: () => api.listSessions(userId),
  });
  const exercises = useQuery({
    queryKey: ["exercises", userId],
    queryFn: () => api.listExercises(userId),
  });

  useEffect(() => {
    if (!directResponse) return;
    const raf = requestAnimationFrame(() => {
      const el = directResponseRef.current;
      if (!el) return;
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
    });
    return () => cancelAnimationFrame(raf);
  }, [directResponse]);

  function prefetchSession(sessionId: string) {
    void qc.prefetchQuery({
      queryKey: ["session", userId, sessionId],
      queryFn: () => api.getSession(userId, sessionId),
      staleTime: 30_000,
    });
  }

  function prefetchExercise(exerciseId: string) {
    void qc.prefetchQuery({
      queryKey: ["exercise", userId, exerciseId],
      queryFn: () => api.getExercise(userId, exerciseId),
      staleTime: 30_000,
    });
  }

  async function handleCreate() {
    if (!query.trim() || creating) return;
    setCreating(true);
    setCreateError(null);
    setCreateNotice(null);
    setFollowUpFailed(false);
    setDirectResponse(null);
    setPendingCreate(null);
    try {
      const followUp = await api.getFollowUp(query);
      setFollowUpQuestions(followUp.questions);
      setDetectedLanguage(followUp.detected_language);
      setDetectedDomain(followUp.detected_domain || "Learning");
      setShowFollowUp(followUp.questions.length > 0);
      setCreating(false);
      if (!followUp.questions.length) setFollowUpFailed(true);
    } catch {
      setCreating(false);
      setFollowUpFailed(true);
      setDetectedLanguage(null);
      setDetectedDomain("Learning");
      setCreateError("Couldn't prepare questions. Retry or continue without them.");
    }
  }

  async function handleFollowUpSubmit(answers: Record<string, string>) {
    const requestId = newRequestId();
    const pending: PendingCreate = {
      query,
      answers,
      requestId,
      language: detectedLanguage,
      domain: detectedDomain,
      dailyMinutes,
      formatType,
      targetDate,
    };
    setPendingCreate(pending);
    await createWithPreferences(pending);
  }

  async function createWithPreferences(pending: PendingCreate) {
    const { answers } = pending;
    setShowFollowUp(false);
    setFollowUpFailed(false);
    setCreating(true);
    setStageLabel("Starting agents");
    setCreateError(null);

    const scope = answers.scope || "foundation";

    try {
      await api.startSessionStream(userId, pending.query, pending.formatType, {
        preferences: answers,
        primary_language: answers.language || answers.primary_language || pending.language,
        scope: scope,
        domain: pending.domain,
        request_id: pending.requestId,
        daily_minutes: pending.dailyMinutes,
        target_date: pending.targetDate || null,
        onStage: (_stage, label) => setStageLabel(label),
        onDone: (res) => {
          setCreating(false);
          setStageLabel(null);
          qc.invalidateQueries({ queryKey: ["sessions", userId] });
          if (res.exercise || res.route === "EXERCISE") {
            qc.invalidateQueries({ queryKey: ["exercises", userId] });
          }
          if (res.session_id && res.learning_session) {
            setPendingCreate(null);
            setSummarySession(res.learning_session as LearningSession);
            setSummarySessionId(res.session_id);
            setShowSummary(true);
          } else if (res.session_id) {
            setPendingCreate(null);
            router.push(`/session/${res.session_id}`);
          } else {
            setPendingCreate(null);
            setDirectResponse(res);
            setCreateNotice(res.exercise?.id ? "Your exercise is ready below." : "Your answer is ready below.");
          }
        },
        onError: (msg) => {
          setCreating(false);
          setStageLabel(null);
          setCreateError(msg);
        },
      });
    } catch {
      setCreating(false);
      setStageLabel(null);
      setCreateError("Couldn't reach the learning service. Is the API running?");
    }
  }

  function handleExplorePath() {
    setShowSummary(false);
    if (summarySessionId) {
      router.push(`/session/${summarySessionId}`);
    }
    setSummarySession(null);
    setSummarySessionId(null);
  }

  return (
    <div className="min-h-screen pb-16">
      <AppHeader
        rightSlot={
          <Button variant="ghost" size="sm" onClick={onSignOut}>
            <span className="max-w-[160px] truncate">{email}</span>
            <span className="text-text-muted">· sign out</span>
          </Button>
        }
      />

      <main className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 md:px-10">
        {/* Hero Goal Composer */}
        <section className="surface p-6 md:p-8">
          <div aria-live="polite" aria-atomic="true" className="sr-only">
            {creating ? stageLabel ?? "Starting agents" : ""}
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="eyebrow">Goal Composer</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-text-strong">
                Start a new path
              </h1>
            </div>
            <span className="font-mono text-xs text-text-muted">
              Roadmap · Lesson · Exercise
            </span>
          </div>

          <form
            className="mt-5 flex flex-col gap-3 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              handleCreate();
            }}
          >
            <input
              placeholder="e.g. Learn Python for data science, Master guitar chords, Financial modeling..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="What do you want to learn?"
              className="accent-ring flex-1 rounded-xl border border-white/12 bg-ink-900/75 px-4 py-3 text-text-strong placeholder:text-text-muted/60"
            />
            <Button
              type="submit"
              id="generate-path"
              variant="primary"
              size="lg"
              loading={creating}
              disabled={!query.trim()}
            >
              {creating ? "Building…" : "Generate"}
            </Button>
          </form>

          <StudySettingsPopover
            formatType={formatType}
            onChangeFormat={setFormatType}
            dailyMinutes={dailyMinutes}
            onChangeDailyMinutes={setDailyMinutes}
            targetDate={targetDate}
            onChangeTargetDate={setTargetDate}
          />

          {creating && <PipelineProgress stageLabel={stageLabel} />}

          {createError && (
            <AlertBanner
              tone="error"
              className="mt-4"
              actions={
                <>
                  {pendingCreate && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={creating}
                      onClick={() => void createWithPreferences(pendingCreate)}
                    >
                      Retry with the same choices
                    </Button>
                  )}
                  {followUpFailed && !creating && (
                    <Button variant="secondary" size="sm" onClick={() => void handleFollowUpSubmit({})}>
                      Continue without questions
                    </Button>
                  )}
                </>
              }
            >
              {createError}
            </AlertBanner>
          )}

          {!createError && followUpFailed && !creating && (
            <AlertBanner
              tone="info"
              className="mt-4"
              actions={
                <Button variant="secondary" size="sm" onClick={() => void handleFollowUpSubmit({})}>
                  Continue without questions
                </Button>
              }
            >
              Preference questions weren&apos;t needed or unavailable. You can generate directly.
            </AlertBanner>
          )}

          {createNotice && (
            <AlertBanner tone="success" role="status" className="mt-4" title={directResponse?.exercise?.id ? "Exercise ready" : "Answered directly"}>
              {createNotice}
            </AlertBanner>
          )}

          {directResponse && (
            <section
              ref={directResponseRef}
              className="mt-5 rounded-2xl border border-white/10 bg-ink-900/60 p-5 md:p-6"
              aria-label="Direct answer"
            >
              <MarkdownContent
                content={
                  directResponse.final_content ||
                  directResponse.exercise?.statement ||
                  "No answer was generated. Please try again."
                }
                grounding={directResponse.grounding}
              />
              <EvidenceSources evidence={directResponse.grounding} />
              {directResponse.exercise?.id && (
                <Button
                  variant="primary"
                  size="md"
                  className="mt-4"
                  onClick={() => router.push(`/exercise/${encodeURIComponent(directResponse.exercise!.id!)}`)}
                >
                  Solve exercise →
                </Button>
              )}
            </section>
          )}
        </section>

        {showFollowUp && (
          <FollowUpModal
            questions={followUpQuestions}
            domain={detectedDomain}
            onSubmit={handleFollowUpSubmit}
            onCancel={() => setShowFollowUp(false)}
          />
        )}

        {showSummary && summarySession && (
          <PathSummaryModal
            session={summarySession}
            query={query}
            domain={detectedDomain}
            onExplore={handleExplorePath}
          />
        )}

        {/* 2-Column Workspace Grid */}
        <div className="mt-8 grid items-start gap-8 lg:grid-cols-12">
          <div className="space-y-8 lg:col-span-8">
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">
                  Your paths
                </h2>
                {sessions.data && (
                  <span className="font-mono text-xs text-text-muted">{sessions.data.length}</span>
                )}
              </div>
              {sessions.isError && (
                <AlertBanner
                  tone="error"
                  actions={
                    <Button variant="secondary" size="sm" onClick={() => void sessions.refetch()}>
                      Retry saved paths
                    </Button>
                  }
                >
                  Could not load saved paths.
                </AlertBanner>
              )}
              {sessions.isLoading ? (
                <div className="grid gap-3">
                  <div className="skeleton-block h-20 rounded-2xl" />
                  <div className="skeleton-block h-20 rounded-2xl" />
                </div>
              ) : sessions.data?.length === 0 ? (
                <EmptyState
                  title="No learning paths yet"
                  description="Enter any skill or goal in the composer above to build your first interactive roadmap."
                />
              ) : (
                <div className="grid gap-3">
                  {sessions.data?.map((s) => (
                    <button
                      key={s.session_id}
                      type="button"
                      onMouseEnter={() => prefetchSession(s.session_id)}
                      onFocus={() => prefetchSession(s.session_id)}
                      onClick={() => router.push(`/session/${s.session_id}`)}
                      className="surface accent-ring group flex items-center justify-between gap-4 p-5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-gold/30"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-text-strong group-hover:text-gold transition-colors">
                          {s.title || "Untitled path"}
                        </p>
                        <p className="mt-1 text-xs text-text-muted">Open skill map &amp; lessons</p>
                      </div>
                      <span className="shrink-0 rounded-lg border border-white/10 bg-ink-900/60 px-3 py-1.5 text-xs font-medium text-text-muted transition-colors group-hover:border-gold/35 group-hover:text-gold">
                        Resume →
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">
                  Saved exercises
                </h2>
                {exercises.data && (
                  <span className="font-mono text-xs text-text-muted">{exercises.data.length}</span>
                )}
              </div>
              {exercises.isError && (
                <AlertBanner
                  tone="error"
                  actions={
                    <Button variant="secondary" size="sm" onClick={() => void exercises.refetch()}>
                      Retry
                    </Button>
                  }
                >
                  Could not load saved exercises.
                </AlertBanner>
              )}
              {exercises.isLoading ? (
                <div className="grid gap-3">
                  <div className="skeleton-block h-16 rounded-2xl" />
                </div>
              ) : exercises.data?.length === 0 ? (
                <EmptyState
                  icon="⌨"
                  title="No saved exercises yet"
                  description="Ask for a standalone coding challenge or quiz above to practice anytime."
                />
              ) : (
                <div className="grid gap-3">
                  {exercises.data?.map((exercise) => (
                    <button
                      key={exercise.id}
                      type="button"
                      onMouseEnter={() => exercise.id && prefetchExercise(exercise.id)}
                      onFocus={() => exercise.id && prefetchExercise(exercise.id)}
                      onClick={() => router.push(`/exercise/${encodeURIComponent(exercise.id!)}`)}
                      className="surface accent-ring group flex items-center justify-between gap-4 p-4 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-gold/30"
                    >
                      <span className="min-w-0 truncate text-sm font-medium text-text-strong group-hover:text-gold transition-colors">
                        {exercise.statement
                          ?.split("\n")
                          .find((line) => line.trim())
                          ?.replace(/^#+\s*/, "")
                          .trim()
                          .slice(0, 100) || "Saved exercise"}
                      </span>
                      <span className="shrink-0 rounded-lg border border-white/10 bg-ink-900/60 px-3 py-1.5 text-xs font-medium text-text-muted transition-colors group-hover:border-gold/35 group-hover:text-gold">
                        Resume →
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>

          <aside className="lg:col-span-4 lg:sticky lg:top-20">
            <KnowledgeUpload userId={userId} />
          </aside>
        </div>
      </main>
    </div>
  );
}
