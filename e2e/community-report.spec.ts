import { readFileSync } from "node:fs";
import { expect, test, type Page, type Route } from "@playwright/test";
import { PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { noSidewaysScroll, ready, signInAs, stubSupabase, tapTargetsOk } from "./helpers";

/*
 * Community week report (15 Dec 2026, Figma section 15): 25a This week row (in community.spec.ts), 25b "+ Log",
 * 25c Copy for Slack, 25d the draft, 25e–g the PDF, 25h an empty week, M25b the phone.
 * Every table, function and storage call is stubbed and keeps what it's sent, like the database.
 */

test.use({ timezoneId: "UTC" });

const NOW = new Date("2026-12-15T15:00:00Z"); // a Tuesday; the week is Mon 14 – Sun 20 Dec
const WEEK = "2026-12-14";
const LAST_WEEK = "2026-12-07";
const FATIMA = "00000000-0000-4000-8000-000000000001";
const SAM = "00000000-0000-4000-8000-000000000002";
const CLIENT = "client-1";

const post = (id: string, over: Record<string, unknown>) => ({
  id,
  platform: "instagram",
  url: `https://example.com/${id}`,
  author: "someone",
  author_name: "Someone",
  community: null,
  title: "",
  body: "A caption",
  likes: 10,
  comments: 2,
  posted_at: "2026-12-13T10:00:00Z",
  thumb_path: null,
  found_via: ["#tag"],
  first_found_at: "2026-12-13T11:00:00Z",
  status: "commented",
  status_by: FATIMA,
  status_at: "2026-12-15T09:00:00Z",
  draft: null,
  comment_text: "Thanks for sharing this.",
  reply_url: null,
  highlight: false,
  outcome: null,
  shot_path: null,
  ...over,
});

const POSTS = [
  post("r1", {
    platform: "reddit",
    community: "Pageants",
    author: "u_first",
    title: "First pageant next month, any tips for the interview?",
    body: "",
    status_at: "2026-12-14T15:00:00Z",
    highlight: true,
    reply_url: "https://reddit.com/r/Pageants/comments/1",
    outcome: "She replied and asked for the prep guide",
    comment_text: "Practise out loud with a friend. It helps more than notes.",
  }),
  post("i1", {
    author: "gown_hunt",
    body: "How many fittings does a custom gown need?",
    highlight: true,
    comment_text: "Usually three. Leave a month for the last one.",
  }),
  post("t1", { platform: "tiktok", author: "stage_ready", status_at: "2026-12-15T11:00:00Z" }),
  post("x1", { platform: "x", author: "plain_talk", status_at: "2026-12-14T18:00:00Z" }),
  post("old", { status_at: "2026-12-09T10:00:00Z", highlight: true }),
  post("s1", { status: "skipped", status_at: "2026-12-15T08:00:00Z" }),
];

const log = (id: string, over: Record<string, unknown>) => ({
  id,
  kind: "dm",
  platform: "instagram",
  what: "Answered a DM about sizes",
  url: null,
  done_on: "2026-12-15",
  highlight: false,
  shot_path: null,
  outcome: null,
  created_by: FATIMA,
  created_at: "2026-12-15T12:00:00Z",
  ...over,
});

const LOGS = [
  log("l1", {
    kind: "group_post",
    platform: "facebook",
    what: "Answered a question about fittings in a pageant moms group",
    highlight: true,
    minutes: 30,
  }),
  log("l2", { done_on: "2026-12-14" }),
];

// "+ Add time" (15 Dec): Fatima's own (she can change it) and Sam's (she can't).
const TIME = [
  {
    id: "t1",
    person: FATIMA,
    done_on: "2026-12-15",
    minutes: 90,
    note: "Read the week’s threads on r/Pageants",
    created_by: FATIMA,
    created_at: "2026-12-15T12:00:00Z",
  },
  {
    id: "t2",
    person: SAM,
    done_on: "2026-12-14",
    minutes: 45,
    note: null,
    created_by: SAM,
    created_at: "2026-12-14T12:00:00Z",
  },
];

const FROZEN_LAST_WEEK = {
  id: "rep-last",
  week_start: LAST_WEEK,
  status: "frozen",
  updated_at: "2026-12-14T09:00:00Z",
  frozen_by: FATIMA,
  frozen_at: "2026-12-14T09:00:00Z",
  data: {
    v: 1,
    client: "OBU Health",
    week: LAST_WEEK,
    numbers: {
      replies: 4,
      fromCommunity: 3,
      logged: 1,
      days: [1, 1, 0, 2, 0, 0, 0],
      platforms: [
        { platform: "reddit", count: 3 },
        { platform: "instagram", count: 1 },
      ],
      people: [{ name: "Fatima", count: 4 }],
      highlights: 1,
      repliedToUs: 1,
      skipped: 2,
    },
    highlights: [
      {
        kind: "post",
        platform: "reddit",
        where: "r/Pageants",
        quote: "Is it normal to be this nervous?",
        reply: "Very normal. Everyone on that stage felt it too.",
        url: "https://reddit.com/r/Pageants/comments/0",
        outcome: "23 upvotes and a thank you",
        shot: null,
      },
    ],
    themes: [{ title: "Nerves before the first stage", text: "Many first-timers.", count: 3 }],
    rising: [{ query: "pageant interview questions", growth: "+250%" }],
    ideas: ["A first-pageant checklist"],
    next: "Keep replying on Reddit\nTry two TikTok replies a day",
    frozenBy: "Fatima Noor",
    frozenAt: "2026-12-14T09:00:00Z",
  },
};

type Row = Record<string, unknown>;
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

type State = {
  posts: Row[];
  logs: Row[];
  reports: Row[];
  time: Row[];
  calls: { name: string; body: Row }[];
};

/** Stub everything the report page reads and writes. */
async function setup(
  page: Page,
  o: { posts?: Row[]; logs?: Row[]; reports?: Row[]; time?: Row[]; reportsFail?: boolean } = {},
): Promise<State> {
  const state: State = {
    posts: structuredClone(o.posts ?? POSTS),
    logs: structuredClone(o.logs ?? LOGS),
    reports: structuredClone(o.reports ?? []),
    time: structuredClone(o.time ?? TIME),
    calls: [],
  };
  const record = (name: string, body: Row) => state.calls.push({ name, body });
  await stubSupabase(page);
  await page.route("**/rest/v1/community_posts**", (route) => json(route, state.posts));
  // Two people on the team: Fatima (signed in) and Sam.
  await page.route("**/rest/v1/rpc/team_members", (route) =>
    json(route, [
      { id: FATIMA, email: "fatima.noor@breakthirty.com", full_name: "Fatima Noor", role: "admin" },
      { id: SAM, email: "sam@breakthirty.com", full_name: "Sam Rivers", role: "member" },
    ]),
  );
  // Time entries, like the database: own ones change; a finalized week's are refused (as RLS hides them).
  await page.route("**/rest/v1/community_time**", (route) => {
    const req = route.request();
    if (req.method() === "GET") return json(route, state.time);
    const id = decodeURIComponent(req.url()).match(/id=eq\.([^&]+)/)?.[1];
    const body = JSON.parse(req.postData() || "{}") as Row;
    record(`time ${req.method()}`, req.method() === "DELETE" ? { id } : body);
    if (req.method() === "POST") {
      state.time.unshift({
        id: `t${state.time.length + 10}`,
        created_by: FATIMA,
        created_at: NOW.toISOString(),
        ...body,
      });
      return route.fulfill({ status: 201, body: "" });
    }
    const hit = state.time.filter((t) => t.id === id);
    if (req.method() === "PATCH") for (const t of hit) Object.assign(t, body);
    if (req.method() === "DELETE") state.time = state.time.filter((t) => t.id !== id);
    return json(
      route,
      hit.map((t) => ({ id: t.id })),
    );
  });
  await page.route("**/rest/v1/community_trends**", (route) =>
    json(route, [
      {
        id: "tr1",
        created_at: "2026-12-14T10:00:00Z",
        rising: [
          { query: "pageant interview questions", growth: "+250%", breakout: false },
          { query: "custom gown fittings", growth: "Breakout", breakout: true },
        ],
      },
    ]),
  );
  // Logs, like the database (29 Dec): a change answers with the rows it changed; Delete only removes your own.
  await page.route("**/rest/v1/community_logs**", (route) => {
    const req = route.request();
    if (req.method() === "GET") return json(route, state.logs);
    const id = decodeURIComponent(req.url()).match(/id=eq\.([^&]+)/)?.[1];
    const body = JSON.parse(req.postData() || "{}") as Row;
    record(`logs ${req.method()}`, req.method() === "DELETE" ? { id } : body);
    if (req.method() === "POST") {
      state.logs.unshift({
        outcome: null,
        created_by: FATIMA,
        created_at: NOW.toISOString(),
        ...body,
      });
      return route.fulfill({ status: 201, body: "" });
    }
    const hit = state.logs.filter(
      (l) => l.id === id && (req.method() !== "DELETE" || l.created_by === FATIMA),
    );
    if (req.method() === "PATCH") for (const l of hit) Object.assign(l, body);
    if (req.method() === "DELETE") state.logs = state.logs.filter((l) => !hit.includes(l));
    return json(
      route,
      hit.map((l) => ({ id: l.id })),
    );
  });
  await page.route("**/rest/v1/community_reports**", (route) => {
    const req = route.request();
    if (req.method() === "GET") {
      if (o.reportsFail) return json(route, { message: "boom" }, 500);
      return json(route, state.reports);
    }
    const body = JSON.parse(req.postData() ?? "{}") as Row;
    record(`reports ${req.method()}`, body);
    if (req.method() === "PATCH") {
      const week = decodeURIComponent(req.url()).match(/week_start=eq\.([^&]+)/)?.[1];
      const hit = state.reports.filter((r) => r.week_start === week && r.status === "draft");
      for (const r of hit) Object.assign(r, body);
      return json(
        route,
        hit.map((r) => ({ id: r.id })),
      );
    }
    state.reports.unshift({
      id: `rep-${state.reports.length + 1}`,
      status: "draft",
      updated_at: NOW.toISOString(),
      frozen_by: null,
      frozen_at: null,
      ...body,
    });
    return route.fulfill({ status: 201, body: "" });
  });
  await page.route("**/rest/v1/rpc/community_report_cleanup", (route) => json(route, []));
  await page.route("**/rest/v1/rpc/set_community_highlight", (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}") as Row;
    record("set_community_highlight", body);
    const p = state.posts.find((x) => x.id === body.p_post);
    if (p) Object.assign(p, { outcome: body.p_outcome, shot_path: body.p_shot_path });
    return route.fulfill({ status: 204, body: "" });
  });
  await page.route("**/rest/v1/rpc/freeze_community_report", (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}") as Row;
    record("freeze", body);
    const row = state.reports.find((r) => r.week_start === body.p_week);
    const frozen = {
      status: "frozen",
      data: body.p_data,
      frozen_by: FATIMA,
      frozen_at: NOW.toISOString(),
    };
    if (row) Object.assign(row, frozen);
    else state.reports.unshift({ id: "rep-new", week_start: body.p_week, ...frozen });
    return json(route, "rep-new");
  });
  await page.route("**/functions/v1/report-themes", (route) => {
    record("report-themes", JSON.parse(route.request().postData() ?? "{}"));
    return json(route, {
      themes: [
        {
          title: "Interview nerves",
          text: "First-timers worry most about the interview round.",
          count: 3,
        },
        { title: "Gown fittings", text: "People ask how many fittings to plan for.", count: 2 },
      ],
    });
  });
  // Screenshots: uploads are kept; removals are recorded; signed URLs point at a tiny image.
  await page.route("**/storage/v1/object/community-shots", (route) => {
    record("remove shots", JSON.parse(route.request().postData() ?? "{}"));
    return json(route, []);
  });
  await page.route("**/storage/v1/object/community-shots/**", (route) => {
    record("upload", { path: route.request().url().split("/community-shots/")[1] });
    return json(route, { Key: "community-shots/x" });
  });
  await page.route("**/storage/v1/object/sign/community-shots**", (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}") as { paths?: string[] };
    return json(
      route,
      (body.paths ?? []).map((p) => ({
        path: p,
        signedURL: `/fonts/missing.png?${p}`,
        error: null,
      })),
    );
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (t: string) => void w.__copied.push(t) },
    });
  });
  await signInAs(page);
  return state;
}

const copied = (page: Page) =>
  page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);

test("draft week (25d / M25b): numbers, highlights, Blip's themes, ideas, next week; saved as you go", async ({
  page,
}, info) => {
  await page.clock.setFixedTime(NOW);
  const state = await setup(page, { reports: [FROZEN_LAST_WEEK] });
  await ready(page, "/community/report");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Week report · 14–20 Dec/);
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  // 1 · Proof of work: 4 commented posts + 2 logs on 5 platforms; 3 starred; 1 with an outcome.
  await expect(page.getByRole("heading", { name: "6 replies across 5 platforms" })).toBeVisible();
  const kpis = page.getByRole("list", { name: "This week in numbers" });
  await expect(kpis).toContainText("6Replies");
  await expect(kpis).toContainText("3Highlights");
  await expect(kpis).toContainText("1Replied to us");
  await expect(page.getByText(/1 skipped/)).toBeVisible();
  // 2 · Highlights: oldest first, the old week's star isn't here.
  const cards = page.getByTestId("highlight");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toContainText("r/Pageants");
  await expect(cards.nth(1)).toContainText("@gown_hunt");
  await expect(cards.nth(2)).toContainText("Facebook group");

  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await noSidewaysScroll(page);
  await expect(page).toHaveScreenshot(`report-draft-${info.project.name}.png`, {
    fullPage: true,
  });

  if (info.project.name === "mobile-390") {
    // M25b: Preview / Copy / Finalize stay at hand above the tab bar, and Blip's button steps aside.
    const bar = page.getByRole("toolbar", { name: "Report actions" });
    await expect(bar).toBeInViewport();
    await expect(page.locator(`button.fixed[aria-label="Ask Blip"]`)).toBeHidden(); // the floating one
    await expect(page).toHaveScreenshot("report-draft-bar-mobile-390.png");
  }

  // Move the Facebook log to the top: the order is saved in the draft.
  await page.getByRole("button", { name: "Move Facebook group up" }).click();
  await page.getByRole("button", { name: "Move Facebook group up" }).click();
  await expect(cards.nth(0)).toContainText("Facebook group");
  await expect
    .poll(() => state.calls.filter((c) => c.name === "reports POST").at(-1)?.body.data)
    .toMatchObject({ order: ["log:l1", "post:r1", "post:i1"] });

  // What happened on a post: saved when you leave the field.
  const outcome = cards.nth(2).getByRole("textbox", { name: "What happened" });
  await outcome.fill("She asked about prices for a custom gown");
  await outcome.press("Enter");
  await expect
    .poll(() => state.calls.find((c) => c.name === "set_community_highlight")?.body)
    .toEqual({
      p_post: "i1",
      p_outcome: "She asked about prices for a custom gown",
      p_shot_path: "", // the function reads "" as none
    });

  // 3 · Blip's themes from this week's commented posts, then checked by a person.
  await page.locator("#main").getByRole("button", { name: "Ask Blip" }).click();
  await expect
    .poll(() => state.calls.find((c) => c.name === "report-themes")?.body)
    .toEqual({ clientId: CLIENT, postIds: ["r1", "i1", "t1", "x1"] });
  const themes = page.getByTestId("theme");
  await expect(themes).toHaveCount(2);
  // Blip's draft needs a person's check; editing a theme counts as one too.
  await page.getByRole("button", { name: "Looks good" }).click();
  await expect(page.getByRole("button", { name: "Looks good" })).toHaveCount(0);
  // A medical claim is flagged as you type.
  const text = themes.nth(1).getByRole("textbox", { name: "What people said" });
  await text.fill("A cure for nerves came up.");
  await expect(themes.nth(1).getByRole("alert")).toContainText("makes a health claim");
  await text.fill("People ask how many fittings to plan for.");
  await expect(themes.nth(1).getByRole("alert")).toHaveCount(0);

  // 4 · Opportunities: the rising searches are in; add a post idea.
  await expect(page.getByText("custom gown fittings", { exact: true })).toBeVisible();
  const idea = page.getByRole("textbox", { name: "A post idea" });
  await idea.fill("How many fittings does a custom gown need?");
  await idea.press("Enter");
  await expect(page.getByRole("button", { name: /Remove “How many fittings/ })).toBeVisible();

  // 5 · Next week.
  await page
    .getByRole("textbox", { name: "Next week’s focus" })
    .fill("Join 30 conversations\nPost the explainer");
  await expect
    .poll(() => {
      const saves = state.calls.filter((c) => c.name.startsWith("reports"));
      return saves.at(-1)?.body.data;
    })
    .toMatchObject({
      themesChecked: true,
      ideas: ["How many fittings does a custom gown need?"],
      next: "Join 30 conversations\nPost the explainer",
    });
  // Typing waits for a pause: far fewer saves than keystrokes.
  expect(state.calls.filter((c) => c.name.startsWith("reports")).length).toBeLessThan(10);
  await noSidewaysScroll(page);
});

test("time (25d, 25i): hours by person and day, Add time, own entries only, Show hours to the client", async ({
  page,
}, info) => {
  await page.clock.setFixedTime(NOW);
  const state = await setup(page, { reports: [FROZEN_LAST_WEEK] });
  await ready(page, "/community/report");
  const time = page.getByRole("region", { name: /Time spent/ });
  // 30 min logged by Fatima + her 1 h 30 min + Sam's 45 min.
  await expect(page.getByTestId("time-total")).toHaveText("2 h 45 min");
  await expect(time.getByRole("list", { name: "Time by person" })).toContainText("Fatima2 h");
  await expect(time.getByRole("list", { name: "Time by person" })).toContainText("Sam45 min");
  // Own entries only: Fatima can change hers, not Sam's.
  const entries = time.getByTestId("time-entry");
  await expect(entries).toHaveCount(2);
  await expect(entries.nth(0).getByRole("button", { name: /^Edit/ })).toBeVisible();
  await expect(entries.nth(1).getByRole("button")).toHaveCount(0);
  await time.scrollIntoViewIfNeeded();
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await expect(time).toHaveScreenshot(`report-time-${info.project.name}.png`);

  // + Add time (25i): who, when, how long, a note.
  await time.getByRole("button", { name: "Add time" }).click();
  const dialog = page.getByRole("dialog", { name: "Add time" });
  await dialog.getByRole("button", { name: "Add time" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Add how long it took.");
  await dialog.getByRole("combobox", { name: "Who" }).selectOption(SAM);
  await dialog.getByRole("textbox", { name: "Hours" }).fill("1");
  await dialog.getByRole("textbox", { name: "Minutes" }).fill("15");
  await dialog.getByRole("textbox", { name: /Note/ }).fill("Planned next week’s replies");
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`report-add-time-${info.project.name}.png`);
  // A day in last week (finalized): its time can't change.
  await dialog.getByRole("combobox", { name: "When" }).selectOption("2026-12-10");
  await expect(dialog.getByRole("alert")).toHaveText(
    "This week’s report is finalized, so its time can’t change.",
  );
  await dialog.getByRole("combobox", { name: "When" }).selectOption("2026-12-15");
  await dialog.getByRole("button", { name: "Add time" }).click();
  await expect(page.getByText("Time added. It counts in this week’s report.")).toBeVisible();
  expect(state.calls.find((c) => c.name === "time POST")?.body).toEqual({
    client_id: CLIENT,
    person: SAM,
    done_on: "2026-12-15",
    minutes: 75,
    note: "Planned next week’s replies",
  });
  await expect(page.getByTestId("time-total")).toHaveText("4 h");

  // Edit and delete her own.
  await entries.filter({ hasText: "1 h 30 min" }).getByRole("button", { name: /^Edit/ }).click();
  const edit = page.getByRole("dialog", { name: "Edit time" });
  await expect(edit.getByRole("textbox", { name: "Hours" })).toHaveValue("1");
  await expect(edit.getByRole("textbox", { name: "Minutes" })).toHaveValue("30");
  await edit.getByRole("textbox", { name: "Hours" }).fill("2");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect
    .poll(() => state.calls.find((c) => c.name === "time PATCH")?.body)
    .toMatchObject({
      minutes: 150,
    });
  await entries
    .filter({ hasText: "2 h 30 min" })
    .getByRole("button", { name: /^Delete/ })
    .click();
  await expect(page.getByText("Deleted 2 h 30 min of time.")).toBeVisible();
  expect(state.calls.find((c) => c.name === "time DELETE")?.body).toEqual({ id: "t1" });

  // Show hours to the client: off by default; on, Slack says the total (never per person).
  const show = time.getByRole("switch", { name: "Show hours to the client" });
  await expect(show).toHaveAttribute("aria-checked", "false");
  await page.getByRole("button", { name: "Copy for Slack" }).filter({ visible: true }).click();
  const preview = page.getByRole("dialog", { name: "Copy for Slack" }).getByTestId("slack-preview");
  await expect(preview).not.toContainText("of work");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Copy for Slack" })).toHaveCount(0);
  await show.click();
  await expect
    .poll(() => state.calls.filter((c) => c.name.startsWith("reports")).at(-1)?.body)
    .toMatchObject({ data: { showHours: true } });
  await page.getByRole("button", { name: "Copy for Slack" }).filter({ visible: true }).click();
  await expect(preview).toContainText(
    "6 replies · 5 platforms · 3 highlights · 1 replied to us · 2 h 30 min of work",
  );
  await expect(preview).not.toContainText("Sam");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Copy for Slack" })).toHaveCount(0);

  // Finalized: it keeps the hours it had and whether the client sees them.
  await page.getByRole("button", { name: "Finalize report" }).filter({ visible: true }).click();
  await page
    .getByRole("dialog", { name: "Finalize this week’s report?" })
    .getByRole("button", { name: "Finalize report" })
    .click();
  await expect
    .poll(() => state.calls.find((c) => c.name === "freeze")?.body)
    .toMatchObject({
      p_data: {
        showHours: true,
        numbers: {
          minutes: 150,
          minutesPeople: [
            { name: "Sam", minutes: 120 },
            { name: "Fatima", minutes: 30 },
          ],
        },
      },
    });
  await expect(
    page.getByText("The client sees the total in the PDF and Slack text."),
  ).toBeVisible();
  await expect(page.getByTestId("time-entry")).toHaveCount(0);
});

test("Logged this week (25k): every log, own ones to edit or delete, the star, the screenshot", async ({
  page,
}, info) => {
  await page.clock.setFixedTime(NOW);
  const logs = [
    ...LOGS.map((l, i) =>
      i === 0
        ? {
            ...l,
            url: "https://facebook.com/groups/pageantmoms/posts/123456789",
            shot_path: `${CLIENT}/logs/l1-a.jpg`,
          }
        : l,
    ),
    log("l3", {
      kind: "comment",
      platform: "reddit",
      what: "Explained fitting timelines in r/Pageants",
      done_on: "2026-12-14",
      created_by: SAM,
      created_at: "2026-12-14T10:00:00Z",
    }),
  ];
  const state = await setup(page, { logs, reports: [FROZEN_LAST_WEEK] });
  await ready(page, "/community/report");

  const logged = page.getByRole("region", { name: "Logged this week" });
  await expect(logged).toContainText("3");
  const rows = logged.getByTestId("logged-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("Group post · Tue 15 Dec · 30 min · You");
  await expect(rows.nth(0).getByRole("link", { name: /facebook\.com\/groups/ })).toHaveAttribute(
    "target",
    "_blank",
  );
  // Sam's: only the star.
  const sams = rows.filter({ hasText: "Explained fitting timelines" });
  await expect(sams).toContainText("Comment · Mon 14 Dec · Sam");
  await expect(sams.getByRole("button", { name: /^(Edit|Delete)/ })).toHaveCount(0);
  await logged.scrollIntoViewIfNeeded();
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await noSidewaysScroll(page);
  await expect(logged).toHaveScreenshot(`report-logged-${info.project.name}.png`);

  // The star is anyone's: Sam's log becomes a highlight.
  await sams.getByRole("button", { name: /^Highlight/ }).click();
  await expect
    .poll(() => state.calls.find((c) => c.name === "logs PATCH")?.body)
    .toEqual({ highlight: true });
  await expect(sams.getByRole("button", { name: /^Highlight/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("highlight")).toHaveCount(4);

  // The screenshot opens big.
  await rows
    .nth(0)
    .getByRole("button", { name: /^See the screenshot/ })
    .click();
  await expect(page.getByRole("dialog", { name: "Screenshot" }).getByRole("img")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Screenshot" })).toHaveCount(0);

  // Edit your own: Log work opens with it; Save changes it.
  await rows.nth(1).getByRole("button", { name: /^Edit/ }).click();
  const edit = page.getByRole("dialog", { name: "Edit logged work" });
  await expect(edit.getByRole("textbox", { name: "What did you do?" })).toHaveValue(
    "Answered a DM about sizes",
  );
  await edit
    .getByRole("textbox", { name: "What did you do?" })
    .fill("Answered a DM about sizes and fittings");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await expect
    .poll(() => state.calls.filter((c) => c.name === "logs PATCH").at(-1)?.body)
    .toMatchObject({ what: "Answered a DM about sizes and fittings", kind: "dm" });
  await expect(rows.nth(1)).toContainText("Answered a DM about sizes and fittings");

  // Delete your own: our own confirm, then the log and its screenshot go.
  await rows
    .nth(0)
    .getByRole("button", { name: /^Delete/ })
    .click();
  const confirm = page.getByRole("dialog", { name: "Delete this log?" });
  await expect(confirm).toContainText("its screenshot is deleted too");
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await confirm.getByRole("button", { name: "Delete log" }).click();
  await expect(page.getByText("Log deleted")).toBeVisible();
  expect(state.calls.find((c) => c.name === "logs DELETE")?.body).toEqual({ id: "l1" });
  await expect
    .poll(() => state.calls.find((c) => c.name === "remove shots")?.body)
    .toEqual({ prefixes: [`${CLIENT}/logs/l1-a.jpg`] });
  await expect(rows).toHaveCount(2);
  await expect(page.getByRole("heading", { name: "6 replies across 4 platforms" })).toBeVisible();
});

test("Logged this week, empty: says so, and Log opens Log work", async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await setup(page, { logs: [], reports: [FROZEN_LAST_WEEK] });
  await ready(page, "/community/report");
  const logged = page.getByRole("region", { name: "Logged this week" });
  await expect(logged.getByRole("heading", { name: "Nothing logged this week" })).toBeVisible();
  await expect(logged.getByRole("button", { name: "Log work" })).toHaveCount(0);
  await logged.getByRole("button", { name: "Log", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Log work" })).toBeVisible();
});

test("Copy for Slack (25c) and Finalize: the finalized report never changes; PDF download", async ({
  page,
}, info) => {
  await page.clock.setFixedTime(NOW);
  const state = await setup(page, {
    reports: [
      {
        id: "rep-draft",
        week_start: WEEK,
        status: "draft",
        updated_at: NOW.toISOString(),
        frozen_by: null,
        frozen_at: null,
        data: {
          themes: [{ title: "Interview nerves", text: "First-timers worry.", count: 3 }],
          themesChecked: true,
          next: "Keep going on Reddit",
        },
      },
    ],
  });
  await ready(page, "/community/report");
  await expect(page.getByTestId("theme")).toHaveCount(1);

  // Phones: the actions sit in the bar at the bottom (M25b).
  const slack = page.getByRole("button", { name: "Copy for Slack" }).filter({ visible: true });
  await slack.click();
  const dialog = page.getByRole("dialog", { name: "Copy for Slack" });
  const preview = dialog.getByTestId("slack-preview");
  await expect(preview).toContainText("*Community · OBU Health · 14–20 Dec*");
  await expect(preview).toContainText("6 replies · 5 platforms · 3 highlights · 1 replied to us");
  await expect(preview).toContainText("• r/Pageants");
  await expect(preview).toContainText("*Next week’s focus*");
  await dialog.getByRole("radio", { name: "Numbers only" }).click();
  await expect(preview).not.toContainText("*This week’s highlights*");
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`report-slack-${info.project.name}.png`);
  await dialog.getByRole("button", { name: "Copy text" }).click();
  expect((await copied(page))[0]).toMatch(/^\*Community · OBU Health · 14–20 Dec\*\n6 replies/);
  // Copying closes it, with a toast.
  await expect(page.getByText("Copied. Paste it in Slack.")).toBeVisible();
  await expect(dialog).toHaveCount(0);

  // Finalize: what's still open is listed, then the report is stored as it is.
  await page.getByRole("button", { name: "Finalize report" }).filter({ visible: true }).click();
  const confirm = page.getByRole("dialog", { name: "Finalize this week’s report?" });
  await expect(confirm).toContainText(
    "Saves this week’s report as it is. You can still make next week’s.",
  );
  await expect(confirm).toContainText(
    "2 · This week’s highlights: Add what happened to 2 highlights",
  );
  await confirm.getByRole("button", { name: "Finalize report" }).click();
  await expect
    .poll(() => state.calls.find((c) => c.name === "freeze")?.body)
    .toMatchObject({
      p_client: CLIENT,
      p_week: WEEK,
      p_data: {
        v: 1,
        client: "OBU Health",
        week: WEEK,
        numbers: { replies: 6, highlights: 3, repliedToUs: 1 },
        themes: [{ title: "Interview nerves" }],
        next: "Keep going on Reddit",
        frozenBy: "Fatima Noor",
      },
    });
  // No draft save races finalizing.
  expect(state.calls.filter((c) => c.name.startsWith("reports"))).toEqual([]);
  await expect(page.getByText("Finalized", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Report finalized. You can download the PDF or copy it for Slack."),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/community\/report\/2026-12-14$/);
  await expect(page.getByTestId("frozen-highlight")).toHaveCount(3);
  // Read-only now: no fields, no Finalize.
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Finalize report" })).toHaveCount(0);

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download PDF" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("community-report-obu-health-2026-12-14.pdf");
  const pdf = await PDFDocument.load(readFileSync(await download.path()));
  expect(pdf.getPageCount()).toBe(3);
});

test("finalized week from the link: read-only, the PDF and Slack read only the finalized report", async ({
  page,
}, info) => {
  await page.clock.setFixedTime(NOW);
  await setup(page, { reports: [FROZEN_LAST_WEEK] });
  await ready(page, `/community/report/${LAST_WEEK}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/7–13 Dec/);
  await expect(
    page.getByText("Finalized by Fatima on 14 Dec. This is the version the client gets."),
  ).toBeVisible();
  await expect(page.getByTestId("frozen-highlight")).toHaveCount(1);
  await expect(page.getByTestId("frozen-highlight")).toContainText("23 upvotes and a thank you");
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await noSidewaysScroll(page);
  await expect(page).toHaveScreenshot(`report-frozen-${info.project.name}.png`, { fullPage: true });

  // Today's posts don't change it: Slack shows last week's finalized numbers.
  await page.getByRole("button", { name: "Copy for Slack" }).click();
  const preview = page.getByRole("dialog", { name: "Copy for Slack" }).getByTestId("slack-preview");
  await expect(preview).toContainText("4 replies · 2 platforms · 1 highlight · 1 replied to us");
});

test("empty week (25h): Blip, Find posts, Log work; the last report to download", async ({
  page,
}, info) => {
  await page.clock.setFixedTime(NOW);
  const state = await setup(page, { posts: [], logs: [], time: [], reports: [FROZEN_LAST_WEEK] });
  await ready(page, `/community/report/${WEEK}`);
  await expect(
    page.getByRole("heading", { name: "Nothing to report yet this week" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Find posts to reply to" })).toBeVisible();
  await expect(page.getByText("Last report · 7–13 Dec")).toBeVisible();
  await expect(page.getByRole("button", { name: "Finalize report" })).toBeDisabled();
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await noSidewaysScroll(page);
  await expect(page).toHaveScreenshot(`report-empty-${info.project.name}.png`, { fullPage: true });

  // + Log (25b): checks first, then saves; it counts at once.
  await page.getByRole("button", { name: "Log work" }).click();
  const dialog = page.getByRole("dialog", { name: "Log work" });
  await expect(dialog.getByRole("combobox", { name: "When" })).toHaveValue(
    WEEK.replace("14", "15"),
  );
  await dialog.getByRole("button", { name: "Log it" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Say what you did.");
  await dialog
    .getByRole("textbox", { name: "What did you do?" })
    .fill("Answered a question about fittings in a pageant moms group");
  await dialog.getByRole("radio", { name: "Group post" }).click();
  await dialog.getByRole("button", { name: "Facebook" }).click();
  await dialog.getByRole("textbox", { name: /Link/ }).fill("facebook.com/groups/1/posts/2");
  // A screenshot, as if pasted or browsed.
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "shot.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  await expect(dialog.getByRole("img", { name: "The screenshot" })).toBeVisible();
  // Time spent (15 Dec): optional; minutes over 59 are refused, then 0 h 45 min.
  await dialog.getByRole("textbox", { name: "Minutes" }).fill("75");
  await dialog.getByRole("button", { name: "Log it" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Minutes go up to 59.");
  await dialog.getByRole("textbox", { name: "Hours" }).fill("0");
  await dialog.getByRole("textbox", { name: "Minutes" }).fill("45");
  await dialog.getByRole("switch", { name: /Highlight in this week’s report/ }).click();
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`report-log-${info.project.name}.png`);
  await dialog.getByRole("button", { name: "Log it" }).click();

  await expect(page.getByText("Logged. It counts in this week’s report.")).toBeVisible();
  const insert = state.calls.find((c) => c.name === "logs POST")!.body;
  expect(insert).toMatchObject({
    client_id: CLIENT,
    kind: "group_post",
    platform: "facebook",
    what: "Answered a question about fittings in a pageant moms group",
    url: "https://facebook.com/groups/1/posts/2",
    done_on: "2026-12-15",
    highlight: true,
    minutes: 45,
  });
  expect(String(insert.shot_path)).toMatch(
    new RegExp(`^${CLIENT}/logs/${insert.id}-[a-z0-9]+\\.(webp|jpg)$`),
  );
  expect(state.calls.find((c) => c.name === "upload")?.body.path).toBe(insert.shot_path);
  // The week isn't empty any more: the draft shows, with the log as a highlight.
  await expect(page.getByRole("heading", { name: "1 reply across 1 platform" })).toBeVisible();
  await expect(page.getByTestId("time-total")).toHaveText("45 min");
  await expect(page.getByTestId("highlight")).toHaveCount(1);
});

test("a week that can't load says so and tries again", async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await setup(page, { reportsFail: true });
  await ready(page, "/community/report");
  await expect(page.getByText("Couldn’t load the report")).toBeVisible();
  await expect(page.getByRole("button", { name: /Try again/ })).toBeVisible();
});

/** The images a PDF holds, as width × height. */
async function pdfImages(path: string): Promise<string[]> {
  const doc = await PDFDocument.load(readFileSync(path));
  const images = doc.context
    .enumerateIndirectObjects()
    .map(([, o]) => o)
    .filter((o): o is PDFRawStream => o instanceof PDFRawStream)
    .filter((o) => o.dict.get(PDFName.of("Subtype"))?.toString() === "/Image");
  // A transparent image's alpha is a second, grey image (its SMask): not one of ours.
  const masks = new Set(images.map((o) => o.dict.get(PDFName.of("SMask"))?.toString()));
  return images
    .filter((o) => !masks.has(doc.context.getObjectRef(o)?.toString()))
    .map((o) => `${o.dict.get(PDFName.of("Width"))}×${o.dict.get(PDFName.of("Height"))}`);
}

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url));

/** Last week, finalized with two screenshots: a WebP one and one that's gone from storage. */
const FROZEN_WITH_SHOTS = {
  ...FROZEN_LAST_WEEK,
  data: {
    ...FROZEN_LAST_WEEK.data,
    highlights: [
      { ...FROZEN_LAST_WEEK.data.highlights[0], shot: `${CLIENT}/reports/${LAST_WEEK}-a/1.webp` },
      {
        ...FROZEN_LAST_WEEK.data.highlights[0],
        url: "https://reddit.com/r/Pageants/comments/9",
        shot: `${CLIENT}/reports/${LAST_WEEK}-a/2.webp`,
      },
    ],
  },
};

/** Storage as it really answers: the files, or a 400 for one that isn't there. */
async function stubPdfFiles(page: Page) {
  await page.route("**/rest/v1/clients?select=wordmark_path**", (route) =>
    json(route, { wordmark_path: `${CLIENT}/wordmark-1.svg` }),
  );
  await page.route("**/storage/v1/object/client-logos/**", (route) =>
    route.fulfill({ body: fixture("report-wordmark.svg"), contentType: "image/svg+xml" }),
  );
  await page.route("**/storage/v1/object/community-shots/**", (route) =>
    route.request().url().endsWith("/1.webp")
      ? route.fulfill({ body: fixture("report-shot.webp"), contentType: "image/webp" })
      : json(route, { statusCode: "404", error: "not_found", message: "Object not found" }, 400),
  );
}

test("PDF with the real kinds of files: an SVG wide logo and a WebP screenshot", async ({
  page,
}) => {
  await page.clock.setFixedTime(NOW);
  await setup(page, { reports: [FROZEN_WITH_SHOTS] });
  await stubPdfFiles(page);
  await ready(page, `/community/report/${LAST_WEEK}`);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download PDF" }).filter({ visible: true }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("community-report-obu-health-2026-12-07.pdf");
  const path = await download.path();
  // The SVG logo drawn at 800 px wide (its 5:1 shape kept) and the WebP screenshot as it is; the missing one left out.
  expect((await pdfImages(path)).sort()).toEqual(["1080×1350", "800×160"]);
  const pdf = await PDFDocument.load(readFileSync(path));
  expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2);
});

test("PDF when the fonts come back as the app page: standard fonts, still downloads", async ({
  page,
}) => {
  await page.clock.setFixedTime(NOW);
  await setup(page, { reports: [FROZEN_WITH_SHOTS] });
  await stubPdfFiles(page);
  // The host answers a missing file with index.html and a 200.
  await page.route("**/fonts/pdf/**", (route) =>
    route.fulfill({ body: "<!doctype html><html></html>", contentType: "text/html" }),
  );
  const warnings: string[] = [];
  page.on("console", (m) => warnings.push(m.text()));
  await ready(page, `/community/report/${LAST_WEEK}`);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download PDF" }).filter({ visible: true }).click(),
  ]);
  const pdf = await PDFDocument.load(readFileSync(await download.path()));
  expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2);
  expect(warnings.join("\n")).toContain("fonts didn't load");
});

test("PDF after a new version went out: says to reload, real error in the console", async ({
  page,
}) => {
  await page.clock.setFixedTime(NOW);
  await setup(page, { reports: [FROZEN_LAST_WEEK] });
  // The PDF code of the version this tab started with is gone.
  await page.route("**/report-pdf*", (route) => route.abort());
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await ready(page, `/community/report/${LAST_WEEK}`);
  await page.getByRole("button", { name: "Download PDF" }).filter({ visible: true }).click();
  await expect(
    page.getByText(
      "30reach was updated since you opened this page. Reload it, then download the PDF again.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  expect(errors.join("\n")).toMatch(/\[report pdf\].*PdfExportError|\[report pdf\]/);
});
