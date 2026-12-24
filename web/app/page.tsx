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
import type { FollowUpQuestion, LearningSession, StartSessionResponse } from "@/lib/types";
import { newRequestId } from "@/lib/useDraft";
import type { AuthSession } from "@/lib/auth";

export default function HomePage() {
  const { userId, email, ready, signIn, signOut } = useUser();
  if (!ready) return <Shell><div className="text-text-muted">Loading…</div></Shell>;
  if (!userId) return <LoginGate onSignIn={signIn} />;
  return <Dashboard userId={userId} email={email ?? userId} onSignOut={signOut} />;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col px-6 py-16">{children}</main>
  );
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
      const result = registering ? await api.register(trimmedEmail, password) : await api.login(trimmedEmail, password);
      onSignIn({ accessToken: result.access_token, userId: result.user_id, email: result.email });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Sign-in failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Shell>
      <div className="flex flex-1 flex-col justify-center">
        <p className="eyebrow mb-4">Adaptive Learning</p>
        <h1 className="max-w-2xl text-5xl font-semibold leading-[1.05] text-text-strong md:text-6xl">
          Click a skill. Learn it.{" "}
          <span style={{ color: "var(--color-gold)" }}>Prove it.</span>
        </h1>
        <p className="mt-5 max-w-xl text-lg text-text-muted">
          MindMorph maps what you want to learn into a skill graph, then adapts the path to how you
          actually perform.
        </p>
        <form
          className="mt-10 flex max-w-md flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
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
            className="accent-ring flex-1 rounded-xl border border-white/10 bg-ink-800 px-4 py-3 text-text-strong placeholder:text-text-muted/60"
          />
          <input id="auth-password" name="password" type="password" required minLength={registering ? 8 : 1}
            autoComplete={registering ? "new-password" : "current-password"}
            placeholder={registering ? "Password (at least 8 characters)" : "Password"}
            value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Password"
            className="accent-ring rounded-xl border border-white/10 bg-ink-800 px-4 py-3 text-text-strong placeholder:text-text-muted/60" />
          {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
          <button
            type="submit"
            disabled={busy}
            className="accent-ring rounded-xl px-5 py-3 font-medium text-ink-900 transition-transform hover:-translate-y-0.5 disabled:opacity-50"
            style={{ background: "var(--color-gold)" }}
          >
            {busy ? "Please wait…" : registering ? "Create account" : "Sign in"}
          </button>
        </form>
        <button type="button" disabled={busy} onClick={() => { setRegistering(!registering); setError(null); }}
          className="accent-ring mt-3 self-start text-sm text-text-muted underline disabled:opacity-50">
          {registering ? "Use an existing account" : "Create an account"}
        </button>
      </div>
    </Shell>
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
  // Path summary modal state
  const [showSummary, setShowSummary] = useState(false);
  const [summarySession, setSummarySession] = useState<LearningSession | null>(null);
  const [summarySessionId, setSummarySessionId] = useState<string | null>(null);
  const [dailyMinutes, setDailyMinutes] = useState<number>(30);
  const [formatType, setFormatType] = useState<"A" | "B" | "C">("B");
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
  const exercises = useQuery({ queryKey: ["exercises", userId], queryFn: () => api.listExercises(userId) });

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

    // Extract scope if present, else fallback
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
            // Show summary card instead of immediately navigating
            setSummarySession(res.learning_session as LearningSession);
            setSummarySessionId(res.session_id);
            setShowSummary(true);
          } else if (res.session_id) {
            setPendingCreate(null);
            // Fallback: navigate directly if no learning_session in response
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
    <Shell>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <p className="eyebrow">MindMorph</p>
        <button
          onClick={onSignOut}
          className="accent-ring max-w-full truncate rounded px-2 py-1 text-sm text-text-muted hover:text-text"
        >
          {email} · sign out
        </button>
      </header>

      <section className="surface mt-8 p-6">
        {/* Screen-reader-only progress: stageLabel is otherwise visible text alone, so a screen reader
            user gets nothing for the ~38s build. Stages arrive a few seconds apart (not token-rate), so
            each one is announced — polite + atomic keeps it from interrupting typing elsewhere. */}
        <div aria-live="polite" aria-atomic="true" className="sr-only">
          {creating ? stageLabel ?? "Starting agents" : ""}
        </div>
        <h2 className="text-xl font-semibold text-text-strong">Start a new path</h2>
        <form
          className="mt-4 flex flex-col gap-3 sm:flex-row"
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
            className="accent-ring flex-1 rounded-xl border border-white/10 bg-ink-850 px-4 py-3 text-text-strong placeholder:text-text-muted/60"
          />
          <button
            type="submit"
            id="generate-path"
            disabled={creating}
            className="accent-ring rounded-xl px-5 py-3 font-medium text-ink-900 disabled:opacity-60"
            style={{ background: "var(--color-gold)" }}
          >
            {creating ? "Building…" : "Generate"}
          </button>
        </form>
        <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-text-muted">
          <label className="flex items-center gap-2">
            <span>Daily pace</span>
            <select
              aria-label="Daily study minutes"
              value={dailyMinutes}
              onChange={(e) => setDailyMinutes(Number(e.target.value))}
              className="accent-ring rounded-lg border border-white/10 bg-ink-850 px-2.5 py-1.5 text-text-strong"
            >
              <option value={20}>20 min / day</option>
              <option value={30}>30 min / day</option>
              <option value={45}>45 min / day</option>
              <option value={60}>60 min / day</option>
              <option value={90}>90 min / day</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <span>Lesson depth</span>
            <select
              aria-label="Lesson depth"
              value={formatType}
              onChange={(e) => setFormatType(e.target.value as "A" | "B" | "C")}
              className="accent-ring rounded-lg border border-white/10 bg-ink-850 px-2.5 py-1.5 text-text-strong"
            >
              <option value="A">5-min Boost</option>
              <option value="B">20-min Builder</option>
              <option value="C">2-hour Sprint</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <span>Target date (optional)</span>
            <input
              type="date"
              aria-label="Target completion date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="accent-ring rounded-lg border border-white/10 bg-ink-850 px-2.5 py-1.5 text-text-strong"
            />
          </label>
          {targetDate && (
            <button
              type="button"
              onClick={() => setTargetDate("")}
              className="accent-ring rounded border border-white/10 px-2 py-1 text-text-muted hover:text-text"
            >
              Clear date
            </button>
          )}
        </div>
        {createError && (
          <p role="alert" className="mt-3 text-sm" style={{ color: "var(--color-review)" }}>
            {createError}
          </p>
        )}
        {createError && pendingCreate && <button type="button" className="accent-ring mt-3 rounded-lg border px-4 py-2" disabled={creating} onClick={() => void createWithPreferences(pendingCreate)}>Retry with the same choices</button>}
        {followUpFailed && !creating && <button type="button" className="accent-ring mt-3 rounded-lg border px-4 py-2" onClick={() => void handleFollowUpSubmit({})}>Continue without questions</button>}
        {createNotice && (
          <div role="status" className="mt-4">
            <p className="eyebrow mb-1">{directResponse?.exercise?.id ? "Exercise ready" : "Answered directly"}</p>
            <p className="text-sm text-text-muted">{createNotice}</p>
          </div>
        )}
        {directResponse && (
          <section
            ref={directResponseRef}
            className="mt-4 rounded-2xl border border-white/10 bg-ink-850/60 p-5 md:p-6"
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
              <button
                type="button"
                onClick={() => router.push(`/exercise/${encodeURIComponent(directResponse.exercise!.id!)}`)}
                className="accent-ring mt-4 inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium text-ink-900 transition-transform hover:-translate-y-0.5"
                style={{ background: "var(--color-gold)" }}
              >
                Solve exercise →
              </button>
            )}
          </section>
        )}
        {creating && (
          <p className="mt-3 flex items-center gap-2 text-sm text-text-muted">
            <span
              className="h-3 w-3 animate-spin rounded-full border-2 border-transparent"
              style={{ borderTopColor: "var(--color-gold)", borderRightColor: "var(--color-gold)" }}
            />
            <span className="eyebrow mb-0">{stageLabel ?? "Starting agents"}</span>
          </p>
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

      <KnowledgeUpload userId={userId} />

      <section className="mt-10">
        <h2 className="text-sm uppercase tracking-wider text-text-muted">Saved exercises</h2>
        {exercises.isError && <p role="alert" className="mt-3 text-sm">Could not load saved exercises. <button className="underline" onClick={() => void exercises.refetch()}>Retry</button></p>}
        <div className="mt-4 grid gap-3">
          {exercises.isLoading && <p className="text-text-muted">Loading…</p>}
          {exercises.data?.length === 0 && (
            <p className="text-text-muted">No saved exercises yet.</p>
          )}
          {exercises.data?.map((exercise) => (
            <button
              key={exercise.id}
              type="button"
              onClick={() => router.push(`/exercise/${encodeURIComponent(exercise.id!)}`)}
              className="surface accent-ring group flex items-center justify-between gap-3 p-5 text-left transition-transform hover:-translate-y-0.5"
            >
              <span className="min-w-0 truncate font-medium text-text-strong">
                {exercise.statement
                  ?.split("\n")
                  .find((line) => line.trim())
                  ?.replace(/^#+\s*/, "")
                  .trim()
                  .slice(0, 100) || "Saved exercise"}
              </span>
              <span className="shrink-0 text-sm text-text-muted group-hover:text-gold">Resume →</span>
            </button>
          ))}
        </div>
      </section>

      {sessions.isError && <p role="alert" className="mt-6 text-sm">Could not load saved paths. <button className="underline" onClick={() => void sessions.refetch()}>Retry saved paths</button></p>}
      <section className="mt-10">
        <h2 className="text-sm uppercase tracking-wider text-text-muted">Your paths</h2>
        <div className="mt-4 grid gap-3">
          {sessions.isLoading && <p className="text-text-muted">Loading…</p>}
          {sessions.data?.length === 0 && (
            <p className="text-text-muted">No paths yet — start one above.</p>
          )}
          {sessions.data?.map((s) => (
            <button
              key={s.session_id}
              onClick={() => router.push(`/session/${s.session_id}`)}
              className="surface accent-ring group flex items-center justify-between gap-3 p-5 text-left transition-transform hover:-translate-y-0.5"
            >
              <span className="min-w-0 truncate font-medium text-text-strong">{s.title || "Untitled path"}</span>
              <span className="shrink-0 text-sm text-text-muted group-hover:text-gold">Resume →</span>
            </button>
          ))}
        </div>
      </section>
    </Shell>
  );
}
