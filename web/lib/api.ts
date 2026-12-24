// Typed client for the MindMorph FastAPI service. All calls are thin wrappers over fetch; the API
// holds no per-request state, so the whole learning_session is passed back and forth as a blob.

import type {
  IngestResponse,
  LearningSession,
  SessionMeta,
  SessionResponse,
  StartSessionResponse,
  FollowUpResponse,
  GroundingInfo,
  Exercise,
  RunResult,
} from "./types";
import { clearAuth, readAuth } from "./auth";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export class LockedError extends Error {
  pending: string[];
  constructor(pending: string[]) {
    super("Node is locked");
    this.name = "LockedError";
    this.pending = pending;
  }
}

async function authenticatedFetch(path: string, init?: RequestInit, authenticated = true): Promise<Response> {
  const token = authenticated ? readAuth()?.accessToken : undefined;
  const headers = new Headers(init?.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  // A delayed failure from an old account must not sign out a newer account.
  if (authenticated && res.status === 401 && (!token || readAuth()?.accessToken === token)) clearAuth();
  return res;
}

function formatErrorDetail(detail: unknown): string | null {
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => {
        if (typeof item === "string") return item.trim();
        if (item && typeof item === "object" && "msg" in item) {
          const msg = String((item as { msg?: unknown }).msg ?? "").replace(/^Value error,\s*/i, "").trim();
          const loc = Array.isArray((item as { loc?: unknown }).loc)
            ? (item as { loc: unknown[] }).loc.filter((part) => part !== "body").join(".")
            : "";
          return msg ? (loc ? `${loc}: ${msg}` : msg) : "";
        }
        return "";
      })
      .filter(Boolean);
    if (messages.length > 0) return messages.join(" ");
  }
  return null;
}

async function readErrorDetail(res: Response, fallback: string): Promise<string> {
  const body = await res.json().catch(() => null);
  const detail = formatErrorDetail(body?.detail ?? body?.error);
  if (detail) return detail;
  if (res.status === 429) return "Too many requests. Please wait a moment and try again.";
  return fallback;
}

async function req<T>(path: string, init?: RequestInit, authenticated = true): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", "application/json");
  const res = await authenticatedFetch(path, { ...init, headers }, authenticated);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const rawDetail = body?.detail ?? body?.error;
    if (res.status === 409 && rawDetail?.error === "locked") throw new LockedError(rawDetail?.pending ?? []);
    // Surface string and validation-array details cleanly for the UI to show.
    const detail = formatErrorDetail(rawDetail);
    if (detail) throw new Error(detail);
    if (res.status === 429) throw new Error("Too many requests. Please wait a moment and try again.");
    throw new Error(`Request failed (${res.status}).`);
  }
  return res.json() as Promise<T>;
}

// Shared SSE frame reader: fetch + reader, not EventSource (which is GET-only). Buffers across reads
// because reader chunks don't align to "\n\n" frame boundaries. `onFrame` returns `true` to stop early
// (a terminal/error frame); otherwise the loop drains the whole stream.
async function readSseFrames(res: Response, onFrame: (evt: any) => boolean | void): Promise<void> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      const line = frame.replace(/^data: /, "").trim();
      if (!line) continue;
      if (onFrame(JSON.parse(line))) return;
    }
  }
}

export const api = {
  login(email: string, password: string) {
    return req<{ access_token: string; user_id: string; email: string }>("/auth/login", {
      method: "POST", body: JSON.stringify({ email, password }),
    }, false);
  },

  register(email: string, password: string) {
    return req<{ access_token: string; user_id: string; email: string }>("/auth/register", {
      method: "POST", body: JSON.stringify({ email, password }),
    }, false);
  },
  getFollowUp(query: string) {
    return req<FollowUpResponse>("/sessions/followup", {
      method: "POST",
      body: JSON.stringify({ query }),
    });
  },

  createSession(userId: string, query: string, formatType = "B", schedule?: { daily_minutes?: number; target_date?: string | null }) {
    return req<StartSessionResponse>("/sessions", {
      method: "POST",
      body: JSON.stringify({
        user_id: userId,
        query,
        format_type: formatType,
        ...(schedule?.daily_minutes ? { daily_minutes: schedule.daily_minutes } : {}),
        ...(schedule?.target_date ? { target_date: schedule.target_date } : {}),
      }),
    });
  },

  updateSchedule(
    userId: string,
    sessionId: string,
    payload: {
      daily_minutes?: number;
      target_date?: string | null;
      clear_target_date?: boolean;
      missed_days?: number[];
      add_missed_day?: number;
      start_date?: string;
    },
  ) {
    return req<SessionResponse>(
      `/sessions/${encodeURIComponent(userId)}/${encodeURIComponent(sessionId)}/schedule`,
      { method: "PATCH", body: JSON.stringify(payload) },
    );
  },

  listSessions(userId: string) {
    return req<SessionMeta[]>(`/sessions/${encodeURIComponent(userId)}`);
  },

  getSession(userId: string, sessionId: string) {
    return req<SessionResponse>(
      `/sessions/${encodeURIComponent(userId)}/${encodeURIComponent(sessionId)}`,
    );
  },

  openLesson(userId: string, sessionId: string, nodeId: string) {
    return req<SessionResponse>(
      `/sessions/${encodeURIComponent(userId)}/${encodeURIComponent(sessionId)}/lessons/${encodeURIComponent(nodeId)}`,
      { method: "POST" },
    );
  },

  newPractice(userId: string, sessionId: string, nodeId: string, revision: string | undefined, requestId: string) {
    return req<SessionResponse>(`/sessions/${encodeURIComponent(userId)}/${encodeURIComponent(sessionId)}/lessons/${encodeURIComponent(nodeId)}/practice`, { method: "POST", body: JSON.stringify({ exercise_revision: revision, request_id: requestId }) });
  },

  grade(userId: string, sessionId: string, nodeId: string, solution: string, exerciseRevision?: string, attemptId?: string) {
    const q = new URLSearchParams({ node_id: nodeId }).toString();
    return req<SessionResponse>(
      `/sessions/${encodeURIComponent(userId)}/${encodeURIComponent(sessionId)}/grade?${q}`,
      { method: "POST", body: JSON.stringify({ solution, exercise_revision: exerciseRevision, attempt_id: attemptId }) },
    );
  },

  getAttempt(userId: string, attemptId: string) {
    return req<import("./types").GradeResult>(`/attempts/${encodeURIComponent(userId)}/${encodeURIComponent(attemptId)}`);
  },

  applyAttempt(userId: string, sessionId: string, nodeId: string, attemptId: string) {
    return req<SessionResponse>(`/sessions/${encodeURIComponent(userId)}/${encodeURIComponent(sessionId)}/attempts/${encodeURIComponent(attemptId)}/apply?node_id=${encodeURIComponent(nodeId)}`, { method: "POST" });
  },

  flagLesson(userId: string, sessionId: string, nodeId: string, reason?: string) {
    return req<SessionResponse>(
      `/sessions/${encodeURIComponent(userId)}/${encodeURIComponent(sessionId)}/lessons/${encodeURIComponent(nodeId)}/flag`,
      { method: "POST", body: JSON.stringify({ reason: reason ?? null }) },
    );
  },

  gradeAssessment(userId: string, sessionId: string, answers: number[] | undefined, action: "submit" | "skip" | "resume" = "submit", quizRevision?: string) {
    return req<SessionResponse>(
      `/sessions/${encodeURIComponent(userId)}/${encodeURIComponent(sessionId)}/assessment`,
      { method: "POST", body: JSON.stringify({ answers, action, quiz_revision: quizRevision }) },
    );
  },

  capabilities() { return req<Record<string, unknown>>("/capabilities"); },
  listExercises(userId: string) { return req<Exercise[]>(`/exercises/${encodeURIComponent(userId)}`); },
  getExercise(userId: string, id: string) { return req<Exercise>(`/exercises/${encodeURIComponent(userId)}/${encodeURIComponent(id)}`); },
  gradeExercise(userId: string, id: string, solution: string, revision: string | undefined, attemptId: string) {
    return req<Exercise & { grade_result?: import("./types").GradeResult }>(`/exercises/${encodeURIComponent(userId)}/${encodeURIComponent(id)}/grade`, { method: "POST", body: JSON.stringify({ solution, exercise_revision: revision, attempt_id: attemptId }) });
  },
  run(basePath: string, solution: string, exerciseRevision: string | undefined, runId: string, signal: AbortSignal, stdin = "") {
    return req<RunResult>(basePath, { method: "POST", body: JSON.stringify({ solution, stdin, exercise_revision: exerciseRevision, run_id: runId }), signal });
  },
  cancelRun(basePath: string, runId: string) {
    const [path, query] = basePath.split("?");
    return req<RunResult>(`${path}/${encodeURIComponent(runId)}${query ? `?${query}` : ""}`, { method: "DELETE" });
  },

  // Streaming chat (SSE over POST). See readSseFrames above for the shared transport.
  async streamChat(
    userId: string,
    sessionId: string,
    nodeId: string | null,
    message: string,
    cb: { onToken: (t: string) => void; onDone: () => void; onError: (m: string) => void; onEvidence?: (e: GroundingInfo) => void },
  ): Promise<void> {
    const res = await authenticatedFetch(
      `/sessions/${encodeURIComponent(userId)}/${encodeURIComponent(sessionId)}/chat`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, node_id: nodeId }),
      },
    );
    if (!res.ok || !res.body) {
      cb.onError(await readErrorDetail(res, `Chat failed (${res.status}).`));
      return;
    }
    let finished = false;
    await readSseFrames(res, (evt: { token?: string; done?: boolean; error?: string; grounding?: GroundingInfo }) => {
      if (evt.grounding) cb.onEvidence?.(evt.grounding);
      if (evt.error) {
        finished = true;
        cb.onError(evt.error);
        return true;
      }
      if (evt.done) {
        finished = true;
        cb.onDone();
        return true;
      }
      if (evt.token) cb.onToken(evt.token);
    });
    if (!finished) cb.onDone();
  },

  // Streaming session create (SSE over POST): one "stage" frame per LangGraph node (scout, academic,
  // market, practical, consensus, reviewer, ...) as orchestration runs, then a "done" frame carrying
  // the same payload shape as createSession's response.
  async startSessionStream(
    userId: string,
    query: string,
    formatType: string,
    opts: {
      preferences?: Record<string, string>;
      primary_language?: string | null;
      scope?: string;
      domain?: string;
      request_id?: string;
      daily_minutes?: number;
      target_date?: string | null;
      onStage: (stage: string, label: string) => void;
      onDone: (res: StartSessionResponse) => void;
      onError: (m: string) => void;
    },
  ): Promise<void> {
    const res = await authenticatedFetch("/sessions/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ 
        user_id: userId, 
        query, 
        format_type: formatType,
        preferences: opts.preferences,
        primary_language: opts.primary_language,
        scope: opts.scope,
        domain: opts.domain,
        request_id: opts.request_id,
        ...(opts.daily_minutes ? { daily_minutes: opts.daily_minutes } : {}),
        ...(opts.target_date ? { target_date: opts.target_date } : {}),
      }),
    });
    if (!res.ok || !res.body) {
      opts.onError(await readErrorDetail(res, `Request failed (${res.status}).`));
      return;
    }
    let finished = false;
    await readSseFrames(
      res,
      (evt: { stage?: string; label?: string; done?: boolean; session?: StartSessionResponse; error?: string }) => {
        if (evt.error) {
          finished = true;
          opts.onError(evt.error);
          return true;
        }
        if (evt.done) {
          finished = true;
          opts.onDone(evt.session as StartSessionResponse);
          return true;
        }
        if (evt.stage) opts.onStage(evt.stage, evt.label ?? evt.stage);
      },
    );
    if (!finished) opts.onError("Stream ended unexpectedly.");
  },

  // Multipart upload — must NOT set Content-Type (the browser sets the multipart boundary), so this
  // bypasses `req` (which forces application/json).
  async ingestKnowledge(userId: string, file: File): Promise<IngestResponse> {
    const form = new FormData();
    form.append("file", file);
    const res = await authenticatedFetch(`/users/${encodeURIComponent(userId)}/knowledge`, {
      method: "POST",
      body: form,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      const detail = body?.detail;
      throw new Error(typeof detail === "string" ? detail : `Upload failed (${res.status}).`);
    }
    return res.json() as Promise<IngestResponse>;
  },
};

export type { LearningSession };
