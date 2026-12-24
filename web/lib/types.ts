// Mirrors the backend learning_session blob (services/learning_service.new_learning_session).
// Kept loose where the backend stores open dicts; only the fields the UI reads are typed.

export type NodeStatus =
  | "available"
  | "in_progress"
  | "mastered"
  | "needs_review"
  | "blocked";

export interface SkillNode {
  id: string;
  label: string;
  description: string;
  level?: "foundational" | "intermediate" | "advanced" | null;
  estimated_minutes?: number | null;
}

export interface ScheduleUnit {
  unit_id: string;
  node_id: string;
  node_label: string;
  title: string;
  kind: "study" | "practice" | "remedial";
  duration_minutes: number;
  part_index: number;
  part_total: number;
}

export interface ScheduleDay {
  day_index: number;
  day_number: number;
  date: string;
  is_missed: boolean;
  capacity_minutes: number;
  allocated_minutes: number;
  units: ScheduleUnit[];
}

export interface RoadmapSchedule {
  status: "optimal" | "infeasible_target" | "completed";
  feasible: boolean;
  daily_minutes: number;
  start_date: string;
  target_date: string | null;
  missed_days: number[];
  completed_nodes: string[];
  remaining_units: number;
  remaining_minutes: number;
  estimated_days: number;
  extra_days_needed: number;
  recommended_daily_minutes: number | null;
  feasibility_note: string;
  days: ScheduleDay[];
  solver_time_ms: number;
}

export interface ScheduleConfig {
  daily_minutes: number;
  target_date?: string | null;
  start_date?: string | null;
  missed_days?: number[];
}

export interface SkillEdge {
  source: string;
  target: string;
  relation?: string | null;
}

export interface SkillGraph {
  summary?: string;
  nodes: SkillNode[];
  edges: SkillEdge[];
}

export interface NodeState {
  knowledge_tracking?: KnowledgeTracking;
  status: NodeStatus;
  best_score: number;
  attempts: number;
  weaknesses: string[];
  last_feedback: GradeResult | null;
  // Deterministic-lock signal set by a sub-40 grade (mirrors services/mastery.py). Optional for
  // backward-compat with sessions persisted before the field existed.
  remediation_pending?: boolean;
}

export type PracticeMode = "foundation" | "standard" | "challenge";

export interface KnowledgeTracking {
  status: "insufficient_evidence" | "ready" | "unavailable";
  probability: number | null;
  observation_count: number;
  model_version: string;
  recommendation: { mode: PracticeMode; reason: string };
}

export interface GradingArtifact {
  format?: string;
  language?: "python" | "javascript" | "sql" | null;
  unit_tests?: string[];
  sql_assertions?: string[];
  rubric?: { criterion?: string; weight?: number }[];
  instructions?: string;
}

export interface Exercise {
  practice_mode?: PracticeMode;
  id?: string;
  grounding?: GroundingInfo | null;
  revision?: string;
  format?: "coding_challenge" | "case_study" | null;
  language?: string | null;
  statement?: string | null;
  status?: string;
  instructions?: string;
  execution_profile?: string;
  availability?: { status?: string; reason?: string };
  rubric?: { criterion_id?: string; criterion?: string; max_points?: number }[];
  grading_artifact?: GradingArtifact | null;
  assessment?: { method?: string; status?: string; profile_id?: string; instructions?: string; [key: string]: unknown } | null;
  last_result?: GradeResult | null;
  attempts?: number;
  history?: GradeResult[];
}

export interface Lesson {
  grounding?: GroundingInfo | null;
  content?: string | null;
  exercise?: Exercise;
}

export interface GradeResult {
  applied?: boolean;
  status?: "graded" | "feedback_only" | "needs_evidence" | "pending" | "retryable_error" | "platform_error" | "invalid_submission";
  mastery_eligible?: boolean;
  attempt_id?: string;
  // Set when the generated tests could not run at all (missing library, undeclared import, absent
  // data file). No score is reported — the submission was never measured, and nothing about the
  // learner may be inferred from it.
  harness_error?: boolean;
  score?: number | null;
  passed?: number;
  total?: number;
  failures?: string[];
  stdout?: string;
  timed_out?: boolean;
  per_criterion?: string[];
  feedback?: string;
  message?: string;
}

export interface RunResult {
  run_id: string;
  status: string;
  stdout?: string;
  stderr?: string;
  message?: string;
  elapsed_ms?: number;
  profile_id?: string;
}

export interface MCQQuestion {
  id?: string;
  node_id: string;
  question: string;
  options: string[];
  correct_index?: number;
  explanation?: string;
}

export interface AssessmentQuiz {
  questions: MCQQuestion[];
}

export interface AssessmentResult {
  question_id: string;
  node_id?: string;
  chosen_index: number;
  correct_index: number;
  explanation?: string;
  is_correct: boolean;
}

export interface Assessment {
  quiz: AssessmentQuiz;
  submitted: boolean;
  status?: "pending" | "skipped" | "submitted";
  quiz_revision?: string;
  results?: AssessmentResult[];
}

export interface ChatMessage {
  grounding?: GroundingInfo | null;
  role: "user" | "assistant";
  content: string;
}

// Funnel timeline entry (services/events.py). Loosely typed — only the fields the UI reads.
export interface LearningEvent {
  ts: string;
  stage: string;
  node_id?: string;
  [key: string]: unknown;
}

export interface LearningSession {
  grounding?: GroundingInfo | null;
  skill_graph: SkillGraph;
  summary?: string | null;
  review_passed?: boolean | null;
  review_notes?: string | null;
  format_type?: string;
  domain?: string | null;
  primary_language?: string | null;
  scope?: string | null;
  preferences?: Record<string, string> | null;
  node_state: Record<string, NodeState>;
  lessons: Record<string, Lesson>;
  selected_node?: string | null;
  assessment?: Assessment | null;
  chat?: ChatMessage[];
  events?: LearningEvent[];
  schedule?: RoadmapSchedule | null;
  schedule_config?: ScheduleConfig | null;
}

export interface SessionMeta {
  session_id: string;
  title: string;
  updated_at: string | null;
}

export interface StartSessionResponse {
  grounding?: GroundingInfo | null;
  route: string;
  session_id?: string | null;
  learning_session?: LearningSession | null;
  final_content?: string | null;
  exercise?: Exercise | null;
}

export interface SessionResponse {
  session_id: string;
  learning_session: LearningSession;
  // Ids of any remedial/unlock nodes an adaptation just added (only non-empty on the grade response
  // that triggered it). Optional: only SessionResponse carries it, and older cached payloads won't.
  new_node_ids?: string[];
  // This submission's grade result (grade responses only). Carried separately from
  // node_state.last_feedback, which the backend clears when a failing grade queues a regenerated
  // lesson — without this the learner would never see the score that failed them.
  grade_result?: GradeResult | null;
}

export interface FollowUpQuestion {
  id: string;
  question: string;
  options: string[];
  default: number;
}

export interface FollowUpResponse {
  questions: FollowUpQuestion[];
  detected_domain: string;
  detected_language: string | null;
  detected_specialization: string | null;
}

export interface IngestResponse {
  filename: string;
  chunks: number;
}

export interface GroundingPassage {
  id: string;
  text: string;
  source: string;
  kind: "personal" | "shared" | "web_snippet" | "web_page";
  source_id?: string | null;
  page?: number | null;
  url?: string | null;
  score: number;
}

export interface GroundingInfo {
  status: "grounded" | "insufficient" | "disabled" | "unavailable";
  passages: GroundingPassage[];
  sources: Record<string, string>;
  warnings: string[];
  elapsed_ms: number;
  candidate_count: number;
}
