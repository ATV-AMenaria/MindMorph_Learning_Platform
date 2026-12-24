import { test, expect } from "@playwright/test";
import { seedUser } from "./auth-fixture";

const GRAPH = {
  summary: "Fractions Mastery Path",
  nodes: [
    { id: "equiv", label: "Equivalent Fractions", description: "Equivalence", level: "foundational" },
    { id: "add", label: "Adding Fractions", description: "Addition", level: "foundational" },
    { id: "mixed", label: "Mixed Numbers", description: "Mixed numbers", level: "intermediate" },
  ],
  edges: [
    { source: "equiv", target: "add", relation: "prerequisite" },
    { source: "add", target: "mixed", relation: "prerequisite" },
  ],
};

function makeSchedule(dailyMinutes: number, missedDays: number[] = [], targetDate: string | null = null) {
  const isMissed0 = missedDays.includes(0);
  if (dailyMinutes >= 60) {
    return {
      status: "optimal",
      feasible: true,
      daily_minutes: dailyMinutes,
      start_date: "2026-12-08",
      target_date: targetDate,
      missed_days: missedDays,
      completed_nodes: [],
      remaining_units: 6,
      remaining_minutes: 70,
      estimated_days: isMissed0 ? 3 : 2,
      extra_days_needed: 0,
      recommended_daily_minutes: dailyMinutes,
      feasibility_note: `Planned 70 min across ${isMissed0 ? 3 : 2} day(s) at ${dailyMinutes} min/day.`,
      solver_time_ms: 2.1,
      days: [
        {
          day_index: 0,
          day_number: 1,
          date: "2026-12-08",
          is_missed: isMissed0,
          capacity_minutes: isMissed0 ? 0 : 60,
          allocated_minutes: isMissed0 ? 0 : 40,
          units: isMissed0
            ? []
            : [
                { unit_id: "equiv__study", node_id: "equiv", node_label: "Equivalent Fractions", title: "Equivalent Fractions — Concept", kind: "study", duration_minutes: 11, part_index: 1, part_total: 1 },
                { unit_id: "equiv__practice", node_id: "equiv", node_label: "Equivalent Fractions", title: "Equivalent Fractions — Practice", kind: "practice", duration_minutes: 9, part_index: 1, part_total: 1 },
                { unit_id: "add__study", node_id: "add", node_label: "Adding Fractions", title: "Adding Fractions — Concept", kind: "study", duration_minutes: 11, part_index: 1, part_total: 1 },
                { unit_id: "add__practice", node_id: "add", node_label: "Adding Fractions", title: "Adding Fractions — Practice", kind: "practice", duration_minutes: 9, part_index: 1, part_total: 1 },
              ],
        },
        {
          day_index: 1,
          day_number: 2,
          date: "2026-12-09",
          is_missed: false,
          capacity_minutes: 60,
          allocated_minutes: 30,
          units: [
            { unit_id: "mixed__study", node_id: "mixed", node_label: "Mixed Numbers", title: "Mixed Numbers — Concept", kind: "study", duration_minutes: 16, part_index: 1, part_total: 1 },
            { unit_id: "mixed__practice", node_id: "mixed", node_label: "Mixed Numbers", title: "Mixed Numbers — Practice", kind: "practice", duration_minutes: 14, part_index: 1, part_total: 1 },
          ],
        },
      ],
    };
  }
  return {
    status: "optimal",
    feasible: true,
    daily_minutes: dailyMinutes,
    start_date: "2026-12-08",
    target_date: targetDate,
    missed_days: missedDays,
    completed_nodes: [],
    remaining_units: 6,
    remaining_minutes: 70,
    estimated_days: 4,
    extra_days_needed: 0,
    recommended_daily_minutes: dailyMinutes,
    feasibility_note: `Planned 70 min across 4 day(s) at ${dailyMinutes} min/day.`,
    solver_time_ms: 1.8,
    days: [
      {
        day_index: 0,
        day_number: 1,
        date: "2026-12-08",
        is_missed: isMissed0,
        capacity_minutes: isMissed0 ? 0 : 20,
        allocated_minutes: isMissed0 ? 0 : 20,
        units: isMissed0
          ? []
          : [
              { unit_id: "equiv__study", node_id: "equiv", node_label: "Equivalent Fractions", title: "Equivalent Fractions — Concept", kind: "study", duration_minutes: 11, part_index: 1, part_total: 1 },
              { unit_id: "equiv__practice", node_id: "equiv", node_label: "Equivalent Fractions", title: "Equivalent Fractions — Practice", kind: "practice", duration_minutes: 9, part_index: 1, part_total: 1 },
            ],
      },
      {
        day_index: 1,
        day_number: 2,
        date: "2026-12-09",
        is_missed: false,
        capacity_minutes: 20,
        allocated_minutes: 20,
        units: [
          { unit_id: "add__study", node_id: "add", node_label: "Adding Fractions", title: "Adding Fractions — Concept", kind: "study", duration_minutes: 11, part_index: 1, part_total: 1 },
          { unit_id: "add__practice", node_id: "add", node_label: "Adding Fractions", title: "Adding Fractions — Practice", kind: "practice", duration_minutes: 9, part_index: 1, part_total: 1 },
        ],
      },
    ],
  };
}

test("switching 20m to 60m and marking a missed day updates roadmap schedule", async ({ page }) => {
  let currentDaily = 20;
  let currentMissed: number[] = [];
  const state: Record<string, unknown> = {
    skill_graph: GRAPH,
    summary: GRAPH.summary,
    node_state: {
      equiv: { status: "available", best_score: 0, attempts: 0, weaknesses: [], last_feedback: null },
      add: { status: "available", best_score: 0, attempts: 0, weaknesses: [], last_feedback: null },
      mixed: { status: "available", best_score: 0, attempts: 0, weaknesses: [], last_feedback: null },
    },
    lessons: {},
    selected_node: null,
    events: [],
    schedule_config: { daily_minutes: 20, missed_days: [] },
    schedule: makeSchedule(20),
  };

  await seedUser(page, "schedule-demo@test.com");
  await page.route("**://localhost:8000/**", async (route) => {
    const req = route.request();
    if (req.method() === "PATCH" && req.url().endsWith("/schedule")) {
      const body = req.postDataJSON() as { daily_minutes?: number; missed_days?: number[] };
      if (body.daily_minutes != null) currentDaily = body.daily_minutes;
      if (body.missed_days != null) currentMissed = body.missed_days;
      state.schedule = makeSchedule(currentDaily, currentMissed);
      state.schedule_config = { daily_minutes: currentDaily, missed_days: currentMissed };
    }
    await route.fulfill({ json: { session_id: "sched-demo", learning_session: state } });
  });

  await page.goto("/session/sched-demo");
  const panel = page.getByRole("region", { name: "Time-aware study schedule" });
  await expect(panel.getByText("Planned 70 min across 4 day(s) at 20 min/day.")).toBeVisible();

  // Switch from 20m to 60m
  await panel.getByRole("button", { name: "60m", exact: true }).click();
  await expect(panel.getByText("Planned 70 min across 2 day(s) at 60 min/day.")).toBeVisible();

  // Mark Day 1 missed
  await panel.getByRole("button", { name: "Mark missed" }).first().click();
  await expect(panel.getByText("Marked as missed — remaining units shifted forward.")).toBeVisible();
});

test("groups Concept and Practice for a skill into one button and disables it while open", async ({ page }) => {
  let openCalls = 0;
  const state: Record<string, unknown> = {
    skill_graph: GRAPH,
    summary: GRAPH.summary,
    node_state: {
      equiv: { status: "available", best_score: 0, attempts: 0, weaknesses: [], last_feedback: null },
      add: { status: "available", best_score: 0, attempts: 0, weaknesses: [], last_feedback: null },
      mixed: { status: "available", best_score: 0, attempts: 0, weaknesses: [], last_feedback: null },
    },
    lessons: {},
    selected_node: null as string | null,
    events: [],
    schedule_config: { daily_minutes: 20, missed_days: [] },
    schedule: makeSchedule(20),
  };

  await seedUser(page, "schedule-group@test.com");
  await page.route("**://localhost:8000/**", async (route) => {
    const req = route.request();
    if (req.method() === "POST" && req.url().endsWith("/lessons/equiv")) {
      openCalls += 1;
      state.selected_node = "equiv";
      state.lessons = {
        equiv: {
          content: "# Equivalent Fractions\n\nMultiply numerator and denominator by the same factor.",
          exercise: { revision: "r1", format: "case_study", statement: "Explain 1/2 = 2/4." },
        },
      };
    }
    await route.fulfill({ json: { session_id: "sched-group", learning_session: state } });
  });

  await page.goto("/session/sched-group");
  const panel = page.getByRole("region", { name: "Time-aware study schedule" });

  // Concept and Practice for Equivalent Fractions share a single button while preserving all details
  const equivBtn = panel.getByRole("button", { name: /Equivalent Fractions/ });
  await expect(equivBtn).toHaveCount(1);
  await expect(equivBtn).toContainText("Concept");
  await expect(equivBtn).toContainText("11m");
  await expect(equivBtn).toContainText("Equivalent Fractions — Concept");
  await expect(equivBtn).toContainText("Practice");
  await expect(equivBtn).toContainText("9m");
  await expect(equivBtn).toContainText("Equivalent Fractions — Practice");

  await equivBtn.click();
  await expect(page.getByRole("heading", { name: "Equivalent Fractions", level: 1 })).toBeVisible();
  await expect(equivBtn).toBeDisabled();
  await expect(equivBtn).toContainText("Open");
  expect(openCalls).toBe(1);
});
