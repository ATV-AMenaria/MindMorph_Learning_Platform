"use client";

export function DashboardSkeleton() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 md:px-10 animate-fade-in">
      <div className="surface p-6 md:p-8">
        <div className="skeleton-line h-3 w-28 mb-3" />
        <div className="skeleton-line h-7 w-72 mb-5" />
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="skeleton-block h-12 flex-1 rounded-xl" />
          <div className="skeleton-block h-12 w-32 rounded-xl" />
        </div>
        <div className="mt-4 flex gap-3">
          <div className="skeleton-line h-8 w-32 rounded-lg" />
          <div className="skeleton-line h-8 w-32 rounded-lg" />
          <div className="skeleton-line h-8 w-36 rounded-lg" />
        </div>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <div className="skeleton-line h-4 w-32" />
          <div className="skeleton-block h-20 rounded-2xl" />
          <div className="skeleton-block h-20 rounded-2xl" />
          <div className="skeleton-block h-20 rounded-2xl" />
        </div>
        <div className="space-y-4 lg:col-span-4">
          <div className="skeleton-line h-4 w-36" />
          <div className="skeleton-block h-48 rounded-2xl" />
        </div>
      </div>
    </div>
  );
}

export function SessionSkeleton() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 md:px-10 animate-fade-in">
      <div className="surface p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="skeleton-line h-4 w-44" />
          <div className="skeleton-line h-6 w-28 rounded-full" />
        </div>
        <div className="skeleton-block h-[420px] rounded-xl" />
      </div>
      <div className="surface mt-6 p-6">
        <div className="skeleton-line h-4 w-36 mb-4" />
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="skeleton-block h-24 rounded-xl" />
          <div className="skeleton-block h-24 rounded-xl" />
          <div className="skeleton-block h-24 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function ExerciseSkeleton() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 md:px-10 animate-fade-in">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="surface p-6 md:p-8 space-y-4">
          <div className="skeleton-line h-3 w-28" />
          <div className="skeleton-line h-6 w-3/4" />
          <div className="skeleton-line h-3 w-full" />
          <div className="skeleton-line h-3 w-5/6" />
          <div className="skeleton-line h-3 w-4/5" />
        </div>
        <div className="surface p-6 md:p-8 space-y-4">
          <div className="skeleton-block h-72 rounded-xl" />
          <div className="skeleton-line h-10 w-36 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function GraphSkeleton() {
  return (
    <div className="surface relative flex h-[480px] w-full flex-col items-center justify-center gap-3 overflow-hidden p-6">
      <div className="lesson-skeleton-spinner" />
      <p className="text-sm text-text-muted">Preparing interactive skill map…</p>
    </div>
  );
}

export function EditorSkeleton() {
  return (
    <div className="skeleton-block flex h-[320px] w-full items-center justify-center rounded-xl">
      <div className="flex items-center gap-2.5 text-xs text-text-muted">
        <span className="lesson-skeleton-spinner" />
        <span>Loading code editor…</span>
      </div>
    </div>
  );
}

const FRIENDLY_STAGE_TEXT: Array<{ match: string; label: string; detail: string }> = [
  { match: "starting", label: "Getting things ready…", detail: "Setting up your personalized learning request." },
  { match: "routing", label: "Understanding your goal…", detail: "Figuring out the best way to help you learn." },
  { match: "scout", label: "Mapping out key topics…", detail: "Breaking your goal down into clear building blocks." },
  { match: "academic", label: "Researching core fundamentals…", detail: "Gathering essential concepts and prerequisites." },
  { match: "market", label: "Checking real-world skills…", detail: "Looking at what skills matter most in practice." },
  { match: "practical", label: "Finding hands-on projects…", detail: "Selecting practical examples to learn by doing." },
  { match: "evidence", label: "Pulling reference material…", detail: "Checking your notes and trusted sources." },
  { match: "consensus", label: "Organizing your learning roadmap…", detail: "Connecting skills in the best learning order." },
  { match: "review", label: "Polishing your learning path…", detail: "Double-checking that nothing important is missing." },
  { match: "content", label: "Writing your explanation…", detail: "Putting together a clear, tailored lesson." },
  { match: "exercise", label: "Creating your practice challenge…", detail: "Preparing a hands-on task to test your skills." },
  { match: "finishing", label: "Putting the finishing touches…", detail: "Almost ready to open." },
];

function toFriendlyStage(stageLabel: string | null): { label: string; detail: string } {
  const s = (stageLabel ?? "").toLowerCase();
  for (const entry of FRIENDLY_STAGE_TEXT) {
    if (s.includes(entry.match)) return { label: entry.label, detail: entry.detail };
  }
  return {
    label: "Crafting your learning experience…",
    detail: "Gathering the right concepts, order, and practice for you.",
  };
}

export function PipelineProgress({ stageLabel }: { stageLabel: string | null }) {
  const { label, detail } = toFriendlyStage(stageLabel);
  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-gold/20 bg-ink-900/60 p-4 animate-fade-in">
      <div className="flex items-center gap-3">
        <span className="lesson-skeleton-spinner shrink-0" />
        <div className="min-w-0">
          <p className="text-sm font-medium text-text-strong">{label}</p>
          <p className="mt-0.5 text-xs text-text-muted">{detail}</p>
        </div>
      </div>

      <div className="mt-3.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10" aria-hidden>
        <div className="skeleton-line h-full w-full rounded-full" />
      </div>
    </div>
  );
}
