"use client";

import { useEffect, useState } from "react";
import type { RoadmapSchedule as RoadmapScheduleT, ScheduleUnit } from "@/lib/types";
import { lockedNodeIds } from "@/lib/status";
import type { LearningSession } from "@/lib/types";

interface RoadmapScheduleProps {
  session: LearningSession;
  updating: boolean;
  onUpdateSchedule: (payload: {
    daily_minutes?: number;
    target_date?: string | null;
    clear_target_date?: boolean;
    missed_days?: number[];
  }) => void;
  onOpenNode: (nodeId: string, locked: boolean) => void;
}

const PRESET_MINUTES = [20, 30, 45, 60];

const KIND_BADGE: Record<ScheduleUnit["kind"], { label: string; color: string }> = {
  study: { label: "Concept", color: "var(--color-available)" },
  practice: { label: "Practice", color: "var(--color-gold)" },
  remedial: { label: "Remedial", color: "var(--color-review)" },
};

type DayNodeGroup = {
  node_id: string;
  units: ScheduleUnit[];
};

function groupDayUnitsByNode(units: ScheduleUnit[]): DayNodeGroup[] {
  const groups: DayNodeGroup[] = [];
  const byNode = new Map<string, DayNodeGroup>();
  for (const unit of units) {
    let group = byNode.get(unit.node_id);
    if (!group) {
      group = { node_id: unit.node_id, units: [] };
      byNode.set(unit.node_id, group);
      groups.push(group);
    }
    group.units.push(unit);
  }
  return groups;
}

export function RoadmapSchedule({
  session,
  updating,
  onUpdateSchedule,
  onOpenNode,
}: RoadmapScheduleProps) {
  const schedule: RoadmapScheduleT | null | undefined = session.schedule;
  const [customMinutes, setCustomMinutes] = useState<string>(
    String(schedule?.daily_minutes ?? session.schedule_config?.daily_minutes ?? 30),
  );
  const [targetInput, setTargetInput] = useState<string>(
    schedule?.target_date ?? session.schedule_config?.target_date ?? "",
  );

  useEffect(() => {
    if (schedule?.daily_minutes != null) {
      setCustomMinutes(String(schedule.daily_minutes));
    }
    setTargetInput(schedule?.target_date ?? "");
  }, [schedule?.daily_minutes, schedule?.target_date]);

  if (!schedule) return null;

  const locked = lockedNodeIds(session.skill_graph, session.node_state);
  const missedSet = new Set(schedule.missed_days ?? []);

  const toggleMissedDay = (dayIndex: number) => {
    const next = new Set(missedSet);
    if (next.has(dayIndex)) next.delete(dayIndex);
    else next.add(dayIndex);
    onUpdateSchedule({ missed_days: Array.from(next).sort((a, b) => a - b) });
  };

  const applyCustomMinutes = () => {
    const parsed = Number(customMinutes);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(5, Math.min(480, Math.round(parsed)));
    setCustomMinutes(String(clamped));
    onUpdateSchedule({ daily_minutes: clamped });
  };

  return (
    <section
      aria-label="Time-aware study schedule"
      className="surface mt-8 p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow">OR-Tools CP-SAT Schedule</p>
          <h2 className="mt-1 text-xl font-semibold text-text-strong">
            Daily Roadmap Plan
          </h2>
          <p className="mt-1 text-sm text-text-muted">
            {schedule.remaining_units} remaining{" "}
            {schedule.remaining_units === 1 ? "unit" : "units"} (
            {schedule.remaining_minutes} min) across{" "}
            <span className="text-text-strong font-medium">
              {schedule.estimated_days}{" "}
              {schedule.estimated_days === 1 ? "day" : "days"}
            </span>
            {schedule.completed_nodes.length > 0 && (
              <> · {schedule.completed_nodes.length} mastered</>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-text-muted mr-1">Daily budget:</span>
          {PRESET_MINUTES.map((mins) => {
            const active = schedule.daily_minutes === mins;
            return (
              <button
                key={mins}
                type="button"
                disabled={updating}
                onClick={() => onUpdateSchedule({ daily_minutes: mins })}
                className="accent-ring rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50"
                style={{
                  borderColor: active ? "var(--color-gold)" : "rgba(255,255,255,0.12)",
                  background: active ? "rgba(234, 179, 8, 0.14)" : "transparent",
                  color: active ? "var(--color-gold)" : "var(--color-text)",
                }}
              >
                {mins}m
              </button>
            );
          })}
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              applyCustomMinutes();
            }}
          >
            <input
              type="number"
              min={5}
              max={480}
              aria-label="Custom daily minutes"
              value={customMinutes}
              onChange={(e) => setCustomMinutes(e.target.value)}
              className="accent-ring w-16 rounded-lg border border-white/10 bg-ink-900 px-2 py-1 text-xs text-text-strong"
            />
            <button
              type="submit"
              disabled={updating}
              className="accent-ring rounded-lg border border-white/15 px-2.5 py-1 text-xs text-text hover:border-white/30 disabled:opacity-50"
            >
              Set
            </button>
          </form>
        </div>
      </div>

      {/* Target date & missed-day controls */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-4 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-text-muted">
            <span>Target date</span>
            <input
              type="date"
              aria-label="Schedule target date"
              value={targetInput}
              onChange={(e) => {
                const val = e.target.value;
                setTargetInput(val);
                if (val) onUpdateSchedule({ target_date: val });
                else onUpdateSchedule({ clear_target_date: true });
              }}
              className="accent-ring rounded-lg border border-white/10 bg-ink-900 px-2.5 py-1 text-xs text-text-strong"
            />
          </label>
          {schedule.target_date && (
            <button
              type="button"
              disabled={updating}
              onClick={() => {
                setTargetInput("");
                onUpdateSchedule({ clear_target_date: true });
              }}
              className="accent-ring rounded-lg border border-white/10 px-2.5 py-1 text-text-muted hover:text-text"
            >
              Clear target
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {missedSet.size > 0 && (
            <button
              type="button"
              disabled={updating}
              onClick={() => onUpdateSchedule({ missed_days: [] })}
              className="accent-ring rounded-lg border border-white/15 px-2.5 py-1 text-text-muted hover:text-text"
            >
              Clear {missedSet.size} missed{" "}
              {missedSet.size === 1 ? "day" : "days"}
            </button>
          )}
          <span className="text-text-muted">
            {updating ? "Replanning…" : `Solved in ${schedule.solver_time_ms} ms`}
          </span>
        </div>
      </div>

      {/* Feasibility banner */}
      <div
        role={schedule.feasible ? "status" : "alert"}
        className="mt-4 rounded-xl border px-4 py-3 text-sm"
        style={{
          borderColor: schedule.feasible
            ? "color-mix(in oklab, var(--color-mastered) 40%, transparent)"
            : "var(--color-review)",
          background: schedule.feasible
            ? "color-mix(in oklab, var(--color-mastered) 8%, transparent)"
            : "color-mix(in oklab, var(--color-review) 10%, transparent)",
          color: schedule.feasible ? "var(--color-text)" : "var(--color-text-strong)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p>{schedule.feasibility_note}</p>
          {!schedule.feasible &&
            schedule.recommended_daily_minutes != null &&
            schedule.recommended_daily_minutes <= 480 && (
              <button
                type="button"
                disabled={updating}
                onClick={() =>
                  onUpdateSchedule({
                    daily_minutes: schedule.recommended_daily_minutes!,
                  })
                }
                className="accent-ring shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold text-ink-900"
                style={{ background: "var(--color-gold)" }}
              >
                Switch to {schedule.recommended_daily_minutes}m/day
              </button>
            )}
        </div>
      </div>

      {/* Day-by-day timeline */}
      {schedule.days.length === 0 ? (
        <p className="mt-4 text-sm text-text-muted">
          All roadmap skills are mastered — no remaining study sessions needed.
        </p>
      ) : (
        <div className="mt-5 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {schedule.days.map((day) => {
            const isMissed = day.is_missed;
            return (
              <div
                key={day.day_index}
                className="rounded-xl border border-white/10 bg-ink-900/60 p-4 flex flex-col justify-between gap-3"
                style={{ opacity: isMissed ? 0.65 : 1 }}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-text-strong">
                        Day {day.day_number}{" "}
                        <span className="font-normal text-xs text-text-muted">
                          · {day.date}
                        </span>
                      </p>
                    </div>
                    <span className="text-xs font-medium text-text-muted">
                      {isMissed
                        ? "Missed (0m)"
                        : `${day.allocated_minutes}/${day.capacity_minutes}m`}
                    </span>
                  </div>

                  {isMissed ? (
                    <p className="mt-3 text-xs text-text-muted italic">
                      Marked as missed — remaining units shifted forward.
                    </p>
                  ) : day.units.length === 0 ? (
                    <p className="mt-3 text-xs text-text-muted italic">
                      Buffer / rest day (prerequisite wait).
                    </p>
                  ) : (
                    <ul className="mt-3 flex flex-col gap-2">
                      {groupDayUnitsByNode(day.units).map((group) => {
                        const isLocked = locked.has(group.node_id);
                        const isActive =
                          session.selected_node === group.node_id &&
                          Boolean(session.lessons?.[group.node_id]);
                        return (
                          <li key={group.node_id}>
                            <button
                              type="button"
                              disabled={isActive}
                              aria-current={isActive ? "true" : undefined}
                              onClick={() => {
                                if (!isActive) onOpenNode(group.node_id, isLocked);
                              }}
                              className={`accent-ring w-full rounded-lg border px-3 py-2 text-left transition-colors ${
                                isActive
                                  ? "cursor-default border-gold/60 bg-ink-850/90"
                                  : "border-white/8 bg-ink-850 hover:border-white/25"
                              } ${isLocked ? "opacity-75" : ""}`}
                            >
                              {isActive && (
                                <div className="mb-1.5 flex items-center justify-end">
                                  <span
                                    className="text-[10px] font-semibold uppercase tracking-wider"
                                    style={{ color: "var(--color-gold)" }}
                                  >
                                    Open
                                  </span>
                                </div>
                              )}
                              <div className="flex flex-col gap-2">
                                {group.units.map((u, idx) => {
                                  const badge = KIND_BADGE[u.kind] ?? KIND_BADGE.study;
                                  return (
                                    <div
                                      key={u.unit_id}
                                      className={idx > 0 ? "border-t border-white/6 pt-2" : ""}
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span
                                          className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider"
                                          style={{ color: badge.color }}
                                        >
                                          {idx === 0 && isLocked && <span aria-hidden>🔒</span>}
                                          {badge.label}
                                        </span>
                                        <span className="text-[11px] text-text-muted">
                                          {u.duration_minutes}m
                                        </span>
                                      </div>
                                      <p className="mt-0.5 text-xs font-medium text-text-strong">
                                        {u.title}
                                      </p>
                                    </div>
                                  );
                                })}
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div className="flex justify-end border-t border-white/6 pt-2">
                  <button
                    type="button"
                    disabled={updating}
                    onClick={() => toggleMissedDay(day.day_index)}
                    className="accent-ring text-[11px] text-text-muted underline hover:text-text disabled:opacity-50"
                  >
                    {isMissed ? "Restore day" : "Mark missed"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
