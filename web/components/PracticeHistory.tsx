import { useState } from "react";
import type { GradeResult } from "@/lib/types";

export interface PracticeAttempt {
  score: number;
  ts?: string;
}

export function practiceAttempts(events: unknown, nodeId: string): PracticeAttempt[] {
  if (!Array.isArray(events)) return [];
  return events
    .filter((event): event is Record<string, unknown> => {
      if (!event || typeof event !== "object") return false;
      const score = (event as Record<string, unknown>).score;
      return (event as Record<string, unknown>).stage === "exercise_graded" &&
        (event as Record<string, unknown>).node_id === nodeId &&
        typeof score === "number" && Number.isFinite(score) && score >= 0 && score <= 100;
    })
    .reverse()
    .map((event) => ({ score: event.score as number, ts: typeof event.ts === "string" ? event.ts : undefined }));
}

function displayDate(ts?: string): string {
  if (!ts || !Number.isFinite(Date.parse(ts))) return "Date unavailable";
  return new Date(ts).toLocaleString();
}

const UNSCORED_STATUS_LABEL: Record<string, string> = {
  feedback_only: "Feedback only",
  needs_evidence: "Needs verification",
  pending: "Pending",
  retryable_error: "Incomplete",
  platform_error: "Unavailable",
  invalid_submission: "Not assessed",
};

export function PracticeHistory({
  events,
  nodeId,
  label,
  exerciseHistory,
}: {
  events: unknown;
  nodeId: string;
  label: string;
  exerciseHistory?: GradeResult[];
}) {
  const [expanded, setExpanded] = useState(false);
  const attempts = practiceAttempts(events, nodeId);
  const shown = expanded ? attempts : attempts.slice(0, 5);
  const unscored = (exerciseHistory ?? [])
    .filter((h) => !h.harness_error && (h.score == null || h.mastery_eligible === false))
    .slice()
    .reverse();

  return (
    <section aria-labelledby="practice-history-heading" className="surface mt-6 overflow-hidden p-5 md:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="practice-history-heading" className="text-lg font-semibold text-text-strong">Practice history: {label}</h2>
        {attempts.length > 5 && (
          <button type="button" className="accent-ring rounded px-3 py-2 text-sm text-text-muted hover:text-text" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
            {expanded ? "Show less" : "Show all"}
          </button>
        )}
      </div>
      {attempts.length === 0 ? (
        <p className="mt-3 text-sm text-text-muted">No recorded practice attempts yet</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[280px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-text-muted"><tr><th scope="col" className="py-2 pr-4">Score</th><th scope="col" className="py-2">Date</th></tr></thead>
            <tbody>{shown.map((attempt, index) => <tr key={`${attempt.ts ?? "missing"}-${index}`} className="border-t border-white/5"><td className="py-2 pr-4 font-medium text-text">{attempt.score}%</td><td className="py-2 text-text-muted">{displayDate(attempt.ts)}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      {unscored.length > 0 && (
        <div className="mt-4 border-t border-white/10 pt-3">
          <p className="text-xs uppercase tracking-wider text-text-muted">Recent feedback &amp; non-mastery checks</p>
          <ul className="mt-2 space-y-2 text-sm">
            {unscored.slice(0, 5).map((item, index) => (
              <li key={item.attempt_id ?? index} className="rounded-lg border border-white/8 bg-ink-900/50 px-3 py-2">
                <span className="font-medium text-text-strong">
                  {UNSCORED_STATUS_LABEL[item.status ?? ""] ?? "Feedback"}
                </span>
                {item.score != null && (
                  <span className="ml-2 text-xs text-text-muted">({Math.round(item.score)}%, does not change mastery)</span>
                )}
                {item.feedback && <p className="mt-1 text-xs text-text-muted">{item.feedback}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
