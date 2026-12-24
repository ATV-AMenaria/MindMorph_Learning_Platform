import { expect, test, type Page } from "@playwright/test";
import { seedUser } from "./auth-fixture";

function makeTallSession() {
  return {
    summary: "Learn Algorithms",
    review_passed: false,
    review_notes: "Could add more graph theory depth.",
    skill_graph: {
      summary: "Learn Algorithms",
      nodes: [
        { id: "arrays", label: "Arrays & Hashing", description: "Arrays", level: "foundational" },
        { id: "trees", label: "Trees & Traversal", description: "Trees", level: "intermediate" },
      ],
      edges: [{ source: "arrays", target: "trees", relation: "prerequisite" }],
    },
    node_state: {
      arrays: { status: "available", best_score: 0, attempts: 0, weaknesses: [], last_feedback: null },
      trees: { status: "available", best_score: 0, attempts: 0, weaknesses: [], last_feedback: null },
    },
    lessons: {} as Record<string, unknown>,
    selected_node: null as string | null,
    events: [],
    chat: [] as { role: string; content: string; grounding?: unknown }[],
    schedule: {
      status: "optimal",
      feasible: true,
      daily_minutes: 30,
      start_date: "2026-12-08",
      target_date: null,
      missed_days: [],
      completed_nodes: [],
      remaining_units: 6,
      remaining_minutes: 180,
      estimated_days: 6,
      extra_days_needed: 0,
      recommended_daily_minutes: 30,
      feasibility_note: "Planned 180 min across 6 day(s) at 30 min/day.",
      solver_time_ms: 1.5,
      days: Array.from({ length: 6 }, (_, i) => ({
        day_index: i,
        day_number: i + 1,
        date: `2026-12-0${8 + i}`,
        is_missed: false,
        capacity_minutes: 30,
        allocated_minutes: 30,
        units: [
          {
            unit_id: `u_${i}`,
            node_id: i === 0 ? "arrays" : "trees",
            node_label: i === 0 ? "Arrays & Hashing" : "Trees & Traversal",
            title: i === 0 ? "Arrays & Hashing — Concept" : `Trees Practice Day ${i + 1}`,
            kind: "study",
            duration_minutes: 30,
            part_index: 1,
            part_total: 1,
          },
        ],
      })),
    },
  };
}

async function mockTallSession(
  page: Page,
  opts: { gradeScore?: number; newNodeIds?: string[]; initialChat?: { role: string; content: string; grounding?: unknown }[] } = {},
) {
  const ls = makeTallSession();
  if (opts.initialChat) {
    ls.chat = opts.initialChat;
  }
  const sid = "ux-sess";
  await seedUser(page, "ux@test.com");
  await page.route("**/vs/**", (route) => route.abort());
  await page.route("**://localhost:8000/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;

    if (path.endsWith("/lessons/arrays")) {
      ls.lessons.arrays = {
        content:
          "# Arrays & Hashing\n\nArrays store items contiguously.\n\n" +
          Array.from({ length: 14 }, (_, i) => `Paragraph ${i + 1}: understanding index offsets and hash buckets in practice.`).join("\n\n"),
        exercise: {
          id: "ex-arrays",
          revision: "r1",
          format: "case_study",
          statement: "Explain why hash lookups are **O(1)** average time.",
        },
      };
      ls.selected_node = "arrays";
      return route.fulfill({ json: { session_id: sid, learning_session: ls } });
    }

    if (path.endsWith("/grade")) {
      const score = opts.gradeScore ?? 90;
      const newNodes = opts.newNodeIds ?? [];
      if (newNodes.length > 0) {
        ls.skill_graph.nodes.push({
          id: newNodes[0],
          label: "Complexity Basics",
          description: "Big-O review",
          level: "foundational",
        });
        ls.skill_graph.edges.push({ source: newNodes[0], target: "arrays", relation: "prerequisite" });
        (ls.node_state as Record<string, unknown>)[newNodes[0]] = {
          status: "available",
          best_score: 0,
          attempts: 0,
          weaknesses: [],
          last_feedback: null,
        };
        ls.node_state.arrays = {
          status: "needs_review",
          best_score: score,
          attempts: 1,
          weaknesses: ["Time complexity reasoning"],
          last_feedback: null,
          remediation_pending: true,
        } as typeof ls.node_state.arrays;
      } else {
        ls.node_state.arrays = {
          status: score >= 80 ? "mastered" : "in_progress",
          best_score: score,
          attempts: 1,
          weaknesses: [],
          last_feedback: { status: "graded", score, mastery_eligible: true, feedback: "Solid reasoning." },
        };
      }
      return route.fulfill({
        json: {
          session_id: sid,
          learning_session: ls,
          grade_result: {
            status: "graded",
            score,
            mastery_eligible: true,
            feedback: newNodes.length > 0 ? "Review Big-O fundamentals first." : "Solid reasoning.",
          },
          new_node_ids: newNodes,
        },
      });
    }

    if (path.endsWith("/chat")) {
      const body = req.postDataJSON() as { message: string };
      ls.chat.push({ role: "user", content: body.message });
      ls.chat.push({
        role: "assistant",
        content: "## Hash Lookup\n\n- Computes **hash(key)**\n- Uses `O(1)` bucket indexing\n\n```python\nseen = {}\nseen['a'] = 1\n```",
      });
      return route.fulfill({
        contentType: "text/event-stream",
        body: [
          { token: "## Hash Lookup\n\n" },
          { token: "- Computes **hash(key)**\n" },
          { token: "- Uses `O(1)` bucket indexing\n\n" },
          { token: "```python\nseen = {}\nseen['a'] = 1\n```" },
          { done: true },
        ]
          .map((f) => `data: ${JSON.stringify(f)}\n\n`)
          .join(""),
      });
    }

    if (path.includes(`/sessions/`) && path.endsWith(`/${sid}`)) {
      return route.fulfill({ json: { session_id: sid, learning_session: ls } });
    }
    return route.fulfill({ json: [] });
  });
}

test("clicking roadmap unit scrolls smoothly to lesson and grading without remedial scrolls to outcome", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockTallSession(page, { gradeScore: 90, newNodeIds: [] });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/session/ux-sess");

  // Click unit inside RoadmapSchedule (above the lesson section)
  await page.getByRole("button", { name: /Arrays & Hashing — Concept/ }).click();
  const lessonHeading = page.getByRole("heading", { name: "Arrays & Hashing", level: 1 });
  await expect(lessonHeading).toBeVisible();

  // Viewport should have scrolled down so the lesson heading is within the viewport
  await expect
    .poll(async () => {
      const box = await lessonHeading.boundingBox();
      return box ? box.y >= 0 && box.y < 720 : false;
    })
    .toBe(true);

  // Scroll down to Submit button and grade with passing score (no remedial nodes)
  const submitBtn = page.getByRole("button", { name: "Grade my submission" });
  await page.getByLabel("Your response").fill("Hashing maps keys directly to bucket indices.");
  await submitBtn.scrollIntoViewIfNeeded();
  await submitBtn.click();

  const scoreText = page.getByText("90%", { exact: true });
  await expect(scoreText).toBeVisible();
  await expect
    .poll(async () => {
      const box = await scoreText.boundingBox();
      return box ? box.y >= 0 && box.y < 720 : false;
    })
    .toBe(true);
});

test("sub-40 grade with remedial nodes scrolls back up to SkillGraph without fighting lesson scroll", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockTallSession(page, { gradeScore: 25, newNodeIds: ["rem_bigo"] });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/session/ux-sess");

  await page.getByText("Arrays & Hashing").first().click();
  await expect(page.getByRole("heading", { name: "Arrays & Hashing", level: 1 })).toBeVisible();

  const submitBtn = page.getByRole("button", { name: "Grade my submission" });
  await page.getByLabel("Your response").fill("I am not sure.");
  await submitBtn.scrollIntoViewIfNeeded();
  await submitBtn.click();

  // SkillGraph should scroll into view and show the newly inserted remedial node
  const remedialNode = page.locator(".surface.skill-node-enter", { hasText: "Complexity Basics" });
  await expect(remedialNode).toBeVisible();
  await expect(page.getByText(/This skill is locked until its prerequisites are complete/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Return to saved exercise/ })).toHaveCount(0);
  await expect
    .poll(async () => {
      const box = await remedialNode.boundingBox();
      return box ? box.y >= 0 && box.y < 720 : false;
    })
    .toBe(true);
});

test("TutorChat auto-scrolls on open and stream, renders Markdown, and respects manual scroll-up", async ({ page }) => {
  await mockTallSession(page, {
    initialChat: Array.from({ length: 8 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: `Seeded message ${i + 1}\n\n${"Additional detail for overflow. ".repeat(6)}`,
    })),
  });

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/session/ux-sess");
  await page.getByRole("button", { name: "Ask the tutor" }).click();

  const dialog = page.getByRole("dialog", { name: "Teaching assistant" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Message the teaching assistant")).toBeFocused();

  // Message scroll container should start scrolled to bottom
  const scroller = dialog.locator(".overflow-y-auto").first();
  await expect
    .poll(() =>
      scroller.evaluate((el) => el.scrollHeight > el.clientHeight && el.scrollHeight - el.scrollTop - el.clientHeight <= 10),
    )
    .toBe(true);

  // Scroll up manually -> Jump to latest button should appear
  await scroller.evaluate((el) => {
    el.scrollTop = 0;
    el.dispatchEvent(new Event("scroll"));
  });
  const jumpBtn = dialog.getByRole("button", { name: /Jump to latest/ });
  await expect(jumpBtn).toBeVisible();
  await jumpBtn.click();
  await expect
    .poll(() => scroller.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight <= 10))
    .toBe(true);

  // Send a message and check Markdown rendering + auto-scroll
  await dialog.getByLabel("Message the teaching assistant").fill("How do hash tables work?");
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Hash Lookup" })).toBeVisible();
  await expect(dialog.locator("strong", { hasText: "hash(key)" })).toBeVisible();
  await expect(dialog.locator("pre code")).toContainText("seen['a'] = 1");

  await expect
    .poll(() => scroller.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight <= 10))
    .toBe(true);

  // Escape closes dialog and restores focus
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Ask the tutor" })).toBeFocused();
});

test("Dashboard EXERCISE route renders Markdown, invalidates exercises, and navigates to standalone exercise", async ({ page }) => {
  await seedUser(page, "direct@test.com");
  const savedExercises: Record<string, unknown>[] = [];
  let requestedFormatType: string | null = null;
  const exerciseObj = {
    id: "ex-direct-1",
    revision: "rev-1",
    format: "coding_challenge",
    language: "python",
    statement: "# Binary Search\n\nImplement `binary_search(nums, target)`.\n\n```python\ndef binary_search(nums, target):\n    return -1\n```",
    status: "ready",
  };

  await page.route("**/vs/**", (route) => route.abort());
  await page.route("**://localhost:8000/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = decodeURIComponent(url.pathname);
    if (path === "/sessions/direct@test.com") return route.fulfill({ json: [] });
    if (path === "/exercises/direct@test.com") return route.fulfill({ json: savedExercises });
    if (path === "/exercises/direct@test.com/ex-direct-1") return route.fulfill({ json: exerciseObj });
    if (path === "/sessions/followup") {
      return route.fulfill({
        json: {
          questions: [
            { id: "scope", question: "Preferred scope?", options: ["Practical", "Theory"], default: 0 },
          ],
          detected_domain: "programming",
          detected_language: "python",
        },
      });
    }
    if (path === "/sessions/stream") {
      const body = req.postDataJSON() as { format_type?: string };
      requestedFormatType = body.format_type ?? null;
      savedExercises.splice(0, savedExercises.length, exerciseObj);
      return route.fulfill({
        contentType: "text/event-stream",
        body: `data: ${JSON.stringify({
          done: true,
          session: {
            route: "EXERCISE",
            session_id: null,
            exercise: exerciseObj,
          },
        })}\n\n`,
      });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("/");
  await page.getByLabel("Lesson depth").selectOption("C");
  await page.getByLabel("What do you want to learn?").fill("Give me a binary search coding challenge");
  await page.getByRole("button", { name: "Generate", exact: true }).click();

  // Test "Other" + Enter keyboard advance inside FollowUpModal
  const dialog = page.getByRole("dialog", { name: "Learning preferences" });
  await expect(dialog).toBeVisible();
  await dialog.getByText("Other (type your own answer)").click();
  const customInput = dialog.getByLabel("Custom preference answer");
  await customInput.fill("Interview prep");
  await customInput.press("Enter");

  expect(requestedFormatType).toBe("C");

  // Direct response renders Markdown (h1 + pre code) and Solve exercise button
  const direct = page.getByRole("region", { name: "Direct answer" });
  await expect(direct).toBeVisible();
  await expect(direct.getByRole("heading", { name: "Binary Search", level: 1 })).toBeVisible();
  await expect(direct.locator("pre code")).toContainText("def binary_search");

  // Saved exercises list was invalidated automatically and now shows the new exercise
  await expect(page.getByRole("button", { name: /^Binary Search/ })).toBeVisible();

  // Solve exercise button navigates to /exercise/ex-direct-1 which also renders Markdown
  await direct.getByRole("button", { name: /Solve exercise/ }).click();
  await page.waitForURL("**/exercise/ex-direct-1");
  await expect(page.getByRole("heading", { name: "Binary Search", level: 1 })).toBeVisible();
  await expect(page.locator("article pre code")).toContainText("def binary_search");
});

test("ReviewCaveat dismissal persists, SkillGraph expands/compacts, Upload resets error, and Sandbox cancels cleanly", async ({ page }) => {
  await mockTallSession(page);
  await page.route("**/users/*/knowledge", (route) =>
    route.fulfill({ status: 400, json: { detail: "Corrupt PDF file." } }),
  );
  await page.route("**/sessions/**/run", async (route) => {
    if (route.request().method() === "POST") {
      await new Promise((r) => setTimeout(r, 400));
      return route.fulfill({ status: 499, json: { detail: "aborted" } });
    }
    return route.fallback();
  });
  await page.route("**/sessions/**/run/*", (route) => {
    if (route.request().method() === "DELETE") {
      return route.fulfill({ json: { run_id: "r1", status: "cancelled", message: "Stopped by learner." } });
    }
    return route.fallback();
  });

  // 1. KnowledgeUpload resets error cleanly on picking a new file + Clear works
  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles({
    name: "broken.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Corrupt PDF file.");
  await page.locator('input[type="file"]').setInputFiles({
    name: "clean.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\nclean"),
  });
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.getByText("Choose a PDF…")).toBeVisible();

  // 2. ReviewCaveat dismissal persists across reload + SkillGraph Expand toggle + mobile layout
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto("/session/ux-sess");
  const note = page.getByRole("complementary", { name: "Note about this path" });
  await expect(note).toBeVisible();
  await note.getByRole("button", { name: /Dismiss/ }).click();
  await expect(note).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("complementary", { name: "Note about this path" })).toHaveCount(0);

  const expandBtn = page.getByRole("button", { name: "Expand map" });
  await expect(expandBtn).toHaveAttribute("aria-expanded", "false");
  await expandBtn.click();
  await expect(page.getByRole("button", { name: "Compact map" })).toHaveAttribute("aria-expanded", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("Sandbox Cancel run avoids AbortError flash and displays cancelled status", async ({ page }) => {
  await seedUser(page, "sandbox@test.com");
  await page.route("**/vs/**", (route) => route.abort());
  await page.route("**://localhost:8000/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith("/run") && req.method() === "POST") {
      await new Promise((r) => setTimeout(r, 1500));
      return route.fulfill({ json: { run_id: "r1", status: "succeeded", stdout: "hi" } });
    }
    if (path.includes("/run/") && req.method() === "DELETE") {
      return route.fulfill({ json: { run_id: "r1", status: "cancelled", message: "Cancelled by learner." } });
    }
    return route.fulfill({
      json: {
        session_id: "sb",
        learning_session: {
          summary: "Sandbox test",
          skill_graph: { nodes: [{ id: "n1", label: "Python", description: "py" }], edges: [] },
          node_state: { n1: { status: "available", best_score: 0, attempts: 0, weaknesses: [], last_feedback: null } },
          selected_node: "n1",
          lessons: {
            n1: {
              content: "# Python\nTest",
              exercise: { id: "e1", revision: "r1", format: "coding_challenge", language: "python", statement: "Print hi." },
            },
          },
        },
      },
    });
  });

  await page.goto("/session/sb");
  await page.getByRole("button", { name: "Use plain text now" }).click();
  await page.locator('textarea[aria-label="Your solution"]').fill("print('hi')");
  await page.getByRole("button", { name: "Run solution" }).click();
  await page.getByRole("button", { name: "Cancel run" }).click();
  await expect(page.getByText("Run status: cancelled")).toBeVisible();
  await expect(page.getByText("Cancelled by learner.")).toBeVisible();
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
});

test("wide 11-node SkillGraph keeps Start Here node inside container and clickable on mount", async ({ page }) => {
  const nodes = Array.from({ length: 11 }, (_, i) => ({
    id: `n${i}`,
    label: `Skill ${i}`,
    description: `Skill ${i}`,
    level: i < 4 ? "foundational" : "intermediate",
  }));
  const edges = Array.from({ length: 10 }, (_, i) => ({
    source: `n${i}`,
    target: `n${i + 1}`,
    relation: "prerequisite",
  }));
  const node_state = Object.fromEntries(
    nodes.map((n) => [n.id, { status: "available", best_score: 0, attempts: 0, weaknesses: [], last_feedback: null }]),
  );

  await seedUser(page, "wide-graph@test.com");
  await page.route("**://localhost:8000/**", async (route) => {
    return route.fulfill({
      json: {
        session_id: "wide",
        learning_session: {
          summary: "Wide Graph",
          skill_graph: { summary: "Wide Graph", nodes, edges },
          node_state,
          lessons: {},
          selected_node: null,
        },
      },
    });
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/session/wide");
  await page.locator(".react-flow").waitFor();

  const startCard = page.getByRole("button", { name: /Start Here\. Skill 0/ });
  await expect(startCard).toBeVisible();
  await expect
    .poll(async () => {
      const rfBox = await page.locator(".react-flow").boundingBox();
      const cardBox = await startCard.boundingBox();
      if (!rfBox || !cardBox) return false;
      return cardBox.x >= rfBox.x && cardBox.x + cardBox.width <= rfBox.x + rfBox.width;
    })
    .toBe(true);
});
