import { expect, test, type Page } from "@playwright/test";
import { noSidewaysScroll, ready, signInAs, stubSupabase, tapTargetsOk } from "./helpers";

/*
 * Slice 19b: Community watchlist (Figma 21b; rebuilt to 21c on 11 Dec, saves at once) and the Engage group in the nav. watch_terms is stubbed.
 * Slice 19c: Find posts (cost first, like Refresh); community-start / -task / -finish are stubbed.
 * Slice 19d: the feed (21a / M21); community_posts, community_runs and set_community_status are stubbed.
 * Slice 19e: Blip's drafts; draft-comment, the clipboard and window.open are stubbed.
 * 9 Dec fixes: several platforms per term, the platform filter, platforms in Find posts, the live checklist.
 * Slice 19f: Blip's suggestions (pulls / posts stubbed) and Google Trends (community-trends stubbed).
 */

const NOW = new Date("2026-12-08T14:30:00Z"); // a Tuesday
const ago = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const FATIMA = "00000000-0000-4000-8000-000000000001";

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
  posted_at: ago(2),
  thumb_path: null,
  found_via: ["#glp1"],
  first_found_at: ago(1),
  status: "new",
  status_by: null,
  status_at: null,
  draft: null,
  comment_text: null,
  reply_url: null,
  highlight: false,
  outcome: null,
  shot_path: null,
  ...over,
});

const POSTS = [
  post("p1", {
    author: "first_timer",
    body: "Week three and the side effects finally eased. Anyone else find mornings easier?",
    likes: 1200,
    comments: 86,
  }),
  post("p2", {
    platform: "reddit",
    author: "curious_reader",
    community: "Semaglutide",
    title: "What do you eat on the first day of a new dose?",
    body: "Trying to plan ahead this time.",
    likes: 148,
    comments: 61,
    posted_at: ago(5),
    found_via: ["r/Semaglutide"],
  }),
  post("p3", {
    author: "coach_daily",
    body: "Three questions to ask before you start a new plan.",
    likes: 4800,
    comments: 213,
    posted_at: ago(9),
    status: "commented",
    status_by: FATIMA,
    status_at: ago(1),
  }),
  post("p4", {
    platform: "x",
    author: "plain_talk",
    body: "Is compounded semaglutide the same thing? Asking before my appointment.",
    likes: 342,
    comments: 57,
    posted_at: ago(26),
    found_via: ['"compounded semaglutide"'],
  }),
  post("p5", { author: "skipped_one", status: "skipped", status_by: FATIMA, status_at: ago(3) }),
];

const RUN = { status: "done", found: 18, credits_used: 8, finished_at: "2026-12-08T14:20:00Z" };

const TERMS = [
  {
    id: "t1",
    platform: "instagram",
    kind: "hashtag",
    term: "glp1",
    source: "person",
    sort: "newest",
    status: "ok",
    last_found_at: null,
    created_at: "2026-12-08T10:00:00Z",
  },
  {
    id: "t2",
    platform: "reddit",
    kind: "subreddit",
    term: "Semaglutide",
    source: "person",
    sort: "newest",
    status: "ok",
    last_found_at: null,
    created_at: "2026-12-08T10:01:00Z",
  },
  {
    id: "t3",
    platform: "x",
    kind: "search",
    term: "compounded semaglutide",
    source: "person",
    sort: "newest",
    status: "unchecked",
    last_found_at: null,
    created_at: "2026-12-08T10:02:00Z",
  },
];

/** The signed-in person in helpers.ts (team_members): Fatima. */
const TEAMMATE_ID = "00000000-0000-4000-8000-000000000001";

async function setup(page: Page, terms: unknown[], posts: unknown[] = [], run: unknown = null) {
  await stubSupabase(page);
  await page.route("**/rest/v1/community_posts**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(posts) }),
  );
  await page.route("**/rest/v1/community_runs**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(run) }),
  );
  // The team's Google Trends checks (9 Dec) and Blip's ideas (10 Dec): none unless a test says.
  await page.route("**/rest/v1/community_trends**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );
  await page.route("**/rest/v1/community_ideas**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "null" }),
  );
  // Work logged with "+ Log" (week report, 15 Dec): none unless a test says.
  await page.route("**/rest/v1/community_logs**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );
  // Time ("+ Add time", 15 Dec) and the reports (which weeks are finalized): none unless a test says.
  await page.route("**/rest/v1/community_time**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );
  await page.route("**/rest/v1/community_reports**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );
  const writes: { method: string; url: string; body: string | null }[] = [];
  // Like the database (21c saves at once): inserts, deletes and sort changes show on the next read.
  let rows = (terms as Record<string, unknown>[]).map((t) => ({ ...t }));
  let next = 1;
  const idsOf = (url: string) =>
    decodeURIComponent(url)
      .match(/id=in\.\(([^)]*)\)/)?.[1]
      .split(",") ?? [];
  await page.route("**/rest/v1/watch_terms**", (route) => {
    const req = route.request();
    if (req.method() === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(rows),
      });
    }
    writes.push({ method: req.method(), url: req.url(), body: req.postData() });
    const body = JSON.parse(req.postData() ?? "null");
    if (req.method() === "POST")
      for (const t of body as Record<string, unknown>[])
        rows.push({
          id: `n${next++}`,
          status: "unchecked",
          last_found_at: null,
          created_at: NOW.toISOString(),
          ...t,
        });
    if (req.method() === "DELETE")
      rows = rows.filter((r) => !idsOf(req.url()).includes(String(r.id)));
    if (req.method() === "PATCH")
      rows = rows.map((r) => (idsOf(req.url()).includes(String(r.id)) ? { ...r, ...body } : r));
    return route.fulfill({ status: req.method() === "POST" ? 201 : 204, body: "" });
  });
  await signInAs(page);
  return writes;
}

/** community-start (preview, then start), community-task and community-finish. Returns the calls made. */
async function stubFind(page: Page) {
  const calls: string[] = [];
  const BY_PLATFORM = [
    { platform: "instagram", terms: 1, credits: 1 },
    { platform: "reddit", terms: 1, credits: 1 },
    { platform: "x", terms: 1, credits: 5 },
  ];
  const TASKS = [
    { id: 1, platform: "instagram", terms: ["#glp1"] },
    { id: 2, platform: "reddit", terms: ["r/Semaglutide"] },
    { id: 3, platform: "x", terms: ['"compounded semaglutide"'] },
  ];
  const credits = { remaining: 588, plan: 1000, periodStart: null, resetsAt: null };
  await page.route("**/functions/v1/community-start**", (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    calls.push(body.preview ? "preview" : `start ${(body.platforms ?? ["all"]).join(",")}`);
    const tasks = TASKS.filter((t) => !body.platforms || body.platforms.includes(t.platform));
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: body.preview ? "preview" : "started",
        estimate: 7,
        terms: 3,
        byPlatform: BY_PLATFORM,
        credits,
        lastRun: null,
        ...(body.preview ? {} : { runId: "run-1", taskIds: tasks.map((t) => t.id), tasks }),
      }),
    });
  });
  await page.route("**/functions/v1/community-task**", (route) => {
    const { taskId } = JSON.parse(route.request().postData() ?? "{}");
    calls.push(`task ${taskId}`);
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        taskId,
        status: "done",
        found: 2,
        newPosts: taskId === 2 ? 0 : 2,
        credits: taskId === 3 ? 5 : 1,
        errorCode: null,
      }),
    });
  });
  await page.route("**/functions/v1/community-finish**", (route) => {
    calls.push("finish");
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "done",
        found: 6,
        newPosts: 4,
        creditsUsed: 7,
        credits: { ...credits, remaining: 581 },
        problems: [],
        finishedAt: "2026-12-08T14:20:00Z",
      }),
    });
  });
  return calls;
}

const phone = (name: string) => name === "mobile-390";

test("first visit: the watchlist like 21c; a term picks its platforms and saves at once", async ({
  page,
}, info) => {
  const writes = await setup(page, []);
  await stubFind(page);
  await ready(page, "/community");
  await expect(page.getByRole("heading", { name: "Watchlist", level: 1 })).toBeVisible();
  await expect(
    page.getByText("30reach searches these for OBU Health when you press Find posts."),
  ).toBeVisible();
  await expect(page.getByText("Nothing watched yet.")).toBeVisible();
  await expect(page.getByText("Add a term to find posts")).toBeVisible();
  const find = page.getByRole("button", { name: "Find posts", exact: true }).filter({
    visible: true,
  });
  await expect(find).toBeDisabled();

  const input = page.getByLabel("A hashtag, r/community or phrase to watch");
  const on = page.getByRole("group", { name: "Watch on" });
  const pill = (name: string) => on.getByRole("button", { name, exact: true });
  // A hashtag: Instagram and TikTok by themselves; Reddit can't watch hashtags.
  await input.fill("#glp1");
  await expect(pill("Instagram")).toHaveAttribute("aria-pressed", "true");
  await expect(pill("TikTok")).toHaveAttribute("aria-pressed", "true");
  await expect(pill("X")).toHaveAttribute("aria-pressed", "false");
  await expect(pill("Reddit")).toBeDisabled();
  await expect(
    page.getByText(
      "Hashtags work on Instagram, TikTok and X. For Reddit, type r/community or a phrase.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  const terms = (i: number) =>
    JSON.parse(writes[i].body ?? "[]").map(
      (t: { platform: string; kind: string; term: string }) => `${t.platform}:${t.kind}:${t.term}`,
    );
  expect(terms(0)).toEqual(["instagram:hashtag:glp1", "tiktok:hashtag:glp1"]);
  await expect(input).toHaveValue("");
  const watching = page.getByRole("list", { name: "Watching" });
  const where = watching.getByRole("group", { name: "Where #glp1 is watched" });
  await expect(where.getByRole("button", { name: "#glp1 on Instagram" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(where.getByRole("button", { name: "#glp1 on X" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  // r/… is Reddit only.
  await input.fill("r/Semaglutide");
  await expect(pill("Reddit")).toHaveAttribute("aria-pressed", "true");
  await expect(pill("Instagram")).toBeDisabled();
  await input.press("Enter");
  await expect.poll(() => writes.length).toBe(2);
  expect(terms(1)).toEqual(["reddit:subreddit:Semaglutide"]);

  // A phrase: TikTok and Reddit by themselves; changed here to X only (X's hint shows).
  await input.fill('"compounded semaglutide"');
  await expect(pill("TikTok")).toHaveAttribute("aria-pressed", "true");
  await expect(pill("Instagram")).toBeDisabled();
  await pill("TikTok").click();
  await pill("Reddit").click();
  await pill("X").click();
  await expect(page.getByText(/X works best with exact phrases\./)).toBeVisible();
  await input.press("Enter");
  await expect.poll(() => writes.length).toBe(3);
  expect(terms(2)).toEqual(["x:search:compounded semaglutide"]);
  await expect(watching.getByRole("listitem")).toHaveCount(3);
  await expect(page.getByText("About 8 credits per Find posts")).toBeVisible();
  await expect(
    page.getByText("· 1 each on Instagram, TikTok and Reddit, 5 for all X terms"),
  ).toBeVisible();
  // Already watched: said, not saved again.
  await input.fill("#GLP1");
  await input.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("#glp1 is already on the watchlist.");
  await input.fill("");

  if (phone(info.project.name)) await tapTargetsOk(page);
  await noSidewaysScroll(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page).toHaveScreenshot(`community-watchlist-${info.project.name}.png`, {
    fullPage: true,
  });

  await expect(find).toBeEnabled();
  await find.click();
  await expect(page.getByRole("dialog", { name: "Find new posts?" })).toBeVisible();
});

test("with terms: one row per term; Where, New this week and stop watching with Undo", async ({
  page,
}, info) => {
  await page.clock.setFixedTime(NOW);
  const writes = await setup(page, TERMS, POSTS);
  await ready(page, "/community");
  if (phone(info.project.name)) {
    // M21: no Watchlist button on phones; "+ Add" after the chips opens it.
    await page
      .getByRole("list", { name: "Watch terms" })
      .getByRole("button", { name: "Add" })
      .click();
  } else {
    await page.getByRole("button", { name: "Watchlist" }).click();
  }
  await expect(page.getByRole("heading", { name: "Watchlist", level: 1 })).toBeVisible();
  const watching = page.getByRole("list", { name: "Watching" });
  const row = (text: string) => watching.getByRole("listitem").filter({ hasText: text });
  await expect(watching.getByRole("listitem")).toHaveCount(3);
  // New this week: the posts each term found in the last 7 days.
  await expect(row("#glp1")).toContainText("3 new this week");
  await expect(row("r/Semaglutide")).toContainText("1 new this week");

  // Where: tap TikTok to watch #glp1 there too.
  await watching.getByRole("button", { name: "#glp1 on TikTok" }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(JSON.parse(writes[0].body ?? "[]")).toEqual([
    {
      client_id: expect.any(String),
      platform: "tiktok",
      kind: "hashtag",
      term: "glp1",
      source: "person",
      sort: "newest",
    },
  ]);
  await expect(watching.getByRole("button", { name: "#glp1 on TikTok" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // A term's only platform can't be switched off there: X stops watching it.
  await expect(watching.getByRole("button", { name: "r/Semaglutide on Reddit" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await watching.getByRole("button", { name: 'Stop watching "compounded semaglutide"' }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1].method).toBe("DELETE");
  expect(decodeURIComponent(writes[1].url)).toContain("id=in.(t3)");
  await expect(watching.getByRole("listitem")).toHaveCount(2);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => writes.length).toBe(3);
  expect(JSON.parse(writes[2].body ?? "[]")[0]).toMatchObject({
    platform: "x",
    kind: "search",
    term: "compounded semaglutide",
    sort: "newest",
  });
  await expect(watching.getByRole("listitem")).toHaveCount(3);
  if (phone(info.project.name)) await tapTargetsOk(page);
  await noSidewaysScroll(page);
});

test("Find posts: the cost first, then every term once, then a toast", async ({ page }, info) => {
  await setup(page, TERMS);
  const calls = await stubFind(page);
  await ready(page, "/community");
  await page.getByRole("button", { name: "Find posts" }).click();
  const dialog = page.getByRole("dialog", { name: "Find new posts?" });
  await expect(dialog.getByText("About 7 credits")).toBeVisible();
  await expect(dialog.getByText("about 581")).toBeVisible();
  // One row per platform, all ticked, each with its cost; X is one search for all its terms.
  for (const name of ["Instagram", "Reddit", "X"])
    await expect(dialog.getByRole("checkbox", { name: new RegExp(`^${name}`) })).toBeChecked();
  await expect(
    dialog.getByText("X is 5 credits for all X terms together (one search)."),
  ).toBeVisible();
  expect(calls).toEqual(["preview"]); // nothing charged yet
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`community-find-${info.project.name}.png`);

  // Unticking X takes its 5 credits off; ticking it again puts them back.
  await dialog.getByRole("checkbox", { name: /^X/ }).click();
  await expect(dialog.getByText("About 2 credits")).toBeVisible();
  await dialog.getByRole("checkbox", { name: /^X/ }).click();
  await expect(dialog.getByText("About 7 credits")).toBeVisible();

  await dialog.getByRole("button", { name: "Find posts" }).click();
  await expect(page.getByText("Found 4 new posts")).toBeVisible();
  await expect(page.getByText("7 credits used")).toBeVisible();
  expect(calls).toEqual([
    "preview",
    "start instagram,reddit,x",
    "task 1",
    "task 2",
    "task 3",
    "finish",
  ]);
});

test("Find posts on some platforms: only their searches run", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  await setup(page, TERMS);
  const calls = await stubFind(page);
  await ready(page, "/community");
  await page.getByRole("button", { name: "Find posts" }).click();
  const dialog = page.getByRole("dialog", { name: "Find new posts?" });
  await dialog.getByRole("checkbox", { name: /^X/ }).click();
  await dialog.getByRole("checkbox", { name: /^Instagram/ }).click();
  await expect(dialog.getByText("About 1 credit")).toBeVisible();
  await dialog.getByRole("button", { name: "Find posts" }).click();
  await expect(page.getByText(/new posts?|No new posts/).first()).toBeVisible();
  expect(calls.slice(0, 3)).toEqual(["preview", "start reddit", "task 2"]);
});

test("add: one word is a hashtag; a changed choice stays while typing the same kind", async ({
  page,
}, info) => {
  test.skip(
    !info.project.name.startsWith("desktop"),
    "data behaviour; the layout is in the screenshots",
  );
  const writes = await setup(page, []);
  await ready(page, "/community");
  const input = page.getByLabel("A hashtag, r/community or phrase to watch");
  const pill = (name: string) =>
    page.getByRole("group", { name: "Watch on" }).getByRole("button", { name, exact: true });
  await input.fill("glp1");
  await pill("X").click();
  await input.fill("glp1tips");
  await expect(pill("X")).toHaveAttribute("aria-pressed", "true");
  await input.press("Enter");
  await expect.poll(() => writes.length).toBe(1);
  expect(
    JSON.parse(writes[0].body ?? "[]").map((t: { platform: string; term: string }) => t.platform),
  ).toEqual(["instagram", "tiktok", "x"]);
  // After adding, the next term picks its own platforms again.
  await input.fill("first week tips");
  await expect(pill("TikTok")).toHaveAttribute("aria-pressed", "true");
  await expect(pill("Reddit")).toHaveAttribute("aria-pressed", "true");
  await expect(pill("X")).toHaveAttribute("aria-pressed", "false");
  await expect(pill("Instagram")).toHaveAttribute("title", /Instagram only watches hashtags/);
});

test("nav: Engage › Community after Create; on phones it's in More", async ({ page }, info) => {
  await setup(page, TERMS);
  if (info.project.name === "mobile-390") {
    await ready(page, "/more");
    await page.getByRole("link", { name: /Community/ }).click();
    await expect(page).toHaveURL(/\/c\/obu-health\/community$/);
    return;
  }
  await ready(page, "/community");
  await expect(page.getByRole("link", { name: "Community" }).first()).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("feed like 21a / M21: chips, tabs, cards, Last found by Find posts, This week on top", async ({
  page,
}, info) => {
  await page.clock.setFixedTime(NOW);
  await setup(page, TERMS, POSTS, RUN);
  await ready(page, "/community");

  const chips = page.getByRole("list", { name: "Watch terms" });
  await expect(chips.getByRole("button", { name: /^All/ })).toHaveText("All 5");
  await expect(chips.getByRole("button", { name: "#glp1 on Instagram (3)" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "New (3)" })).toBeChecked();
  const list = page.getByRole("list", { name: "New posts" });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(list.getByRole("listitem").first()).toContainText("@first_timer");
  await expect(list.getByText("r/Semaglutide · u/curious_reader")).toBeVisible();
  await expect(list.getByText("Found via r/Semaglutide")).toBeVisible();
  // One copy shows per size: under the title on phones, next to Find posts from tablet up.
  await expect(
    page.getByText(/^Last found 8 Dec, \d\d:\d\d · 8 credits$/).filter({ visible: true }),
  ).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "This week" })).toBeVisible();
  // Desktop (10 Dec): no panel until a post is opened; the feed uses the full width.
  await expect(page.getByRole("complementary", { name: "The post" })).toHaveCount(0);

  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await noSidewaysScroll(page);
  await expect(page).toHaveScreenshot(`community-feed-${info.project.name}.png`, {
    fullPage: true,
  });

  // A chip filters; Commented shows who.
  await chips.getByRole("button", { name: /Semaglutide on Reddit/ }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await chips.getByRole("button", { name: /^All/ }).click();
  await page.getByRole("radio", { name: "Commented (1)" }).click();
  await expect(page.getByText("Commented by Fatima")).toBeVisible();

  // Skipped (10 Dec check): visible and working at every size.
  const skipped = page.getByRole("radio", { name: "Skipped (1)" });
  await expect(skipped).toBeInViewport();
  await skipped.click();
  await expect(skipped).toBeChecked();
  await expect(page.getByRole("list", { name: "Skipped posts" }).getByRole("listitem")).toHaveCount(
    1,
  );
  await expect(page.getByRole("list", { name: "Skipped posts" })).toContainText("@skipped_one");
  await noSidewaysScroll(page);
});

// Community › Logged (29 Dec, Figma 25j / M25c–e): the week's logs, own ones to fix, earlier weeks read only once finalized.
const SAM = "00000000-0000-4000-8000-000000000002";
const LOGGED = [
  {
    id: "lg1",
    kind: "comment",
    platform: "x",
    what: "Replied to a thread asking how long the first dose takes to work",
    url: "https://x.com/obuhealth/status/1874012345678901234",
    done_on: "2026-12-08",
    highlight: true,
    shot_path: "client-1/logs/lg1-a.jpg",
    outcome: null,
    minutes: 30,
    created_by: FATIMA,
    created_at: "2026-12-08T12:00:00Z",
  },
  {
    id: "lg2",
    kind: "group_post",
    platform: "reddit",
    what: "Answered a question about side effects in a support group",
    url: null,
    done_on: "2026-12-07",
    highlight: false,
    shot_path: null,
    outcome: null,
    minutes: null,
    created_by: SAM,
    created_at: "2026-12-07T12:00:00Z",
  },
  {
    id: "lg3",
    kind: "dm",
    platform: "instagram",
    what: "Sent the dosing guide to someone who asked in a DM",
    url: null,
    done_on: "2026-12-02",
    highlight: false,
    shot_path: null,
    outcome: null,
    minutes: 15,
    created_by: FATIMA,
    created_at: "2026-12-02T12:00:00Z",
  },
];

async function stubLogged(page: Page, logs: unknown[]) {
  const fulfill = (body: unknown) => ({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
  await page.route("**/rest/v1/community_logs**", (route) => route.fulfill(fulfill(logs)));
  // Last week's report (30 Nov – 6 Dec) is finalized: its logs are read only.
  await page.route("**/rest/v1/community_reports**", (route) =>
    route.fulfill(
      fulfill([
        {
          id: "rep-1",
          week_start: "2026-11-30",
          status: "frozen",
          updated_at: "2026-12-07T09:00:00Z",
          frozen_by: FATIMA,
          frozen_at: "2026-12-07T09:00:00Z",
          data: {},
        },
      ]),
    ),
  );
  await page.route("**/rest/v1/rpc/team_members", (route) =>
    route.fulfill(
      fulfill([
        {
          id: FATIMA,
          email: "fatima.noor@breakthirty.com",
          full_name: "Fatima Noor",
          role: "admin",
        },
        { id: SAM, email: "sam@breakthirty.com", full_name: "Sam Rivers", role: "member" },
      ]),
    ),
  );
  await page.route("**/storage/v1/object/sign/community-shots**", (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}") as { paths?: string[] };
    return route.fulfill(
      fulfill(
        (body.paths ?? []).map((p) => ({ path: p, signedURL: `/icon-192.png?${p}`, error: null })),
      ),
    );
  });
}

test("Logged (25j / M25c–e): this week's logs, own ones to edit, the link, the screenshot, earlier weeks", async ({
  page,
}, info) => {
  await page.clock.setFixedTime(NOW);
  await setup(page, TERMS, POSTS, RUN);
  await stubLogged(page, LOGGED);
  await ready(page, "/community");

  await page.getByRole("radio", { name: "Logged (2)" }).click();
  const week = page.getByRole("combobox", { name: "Week" });
  await expect(week).toHaveValue("2026-12-07");
  await expect(week.locator("option")).toHaveText([
    "This week · 7–13 Dec",
    "Last week · 30 Nov – 6 Dec · finalized",
  ]);
  // The posts' platform filter and sort don't apply to logs.
  await expect(page.getByRole("radiogroup", { name: "Platform" })).toHaveCount(0);
  await expect(page.getByRole("radiogroup", { name: "Sort" })).toHaveCount(0);

  const rows = page.getByTestId("logged-row");
  await expect(rows).toHaveCount(2);
  // Newest day first. Fatima's own: Edit and Delete; Sam's: only the star.
  const mine = rows.nth(0);
  await expect(mine).toContainText("Comment · Tue 8 Dec · 30 min · You");
  await expect(mine.getByRole("button", { name: /^Edit/ })).toBeVisible();
  await expect(mine.getByRole("button", { name: /^Delete/ })).toBeVisible();
  await expect(mine.getByRole("button", { name: /^Highlight/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const link = mine.getByRole("link", { name: /x\.com\/obuhealth/ });
  await expect(link).toHaveAttribute("href", "https://x.com/obuhealth/status/1874012345678901234");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(rows.nth(1)).toContainText("Group post · Mon 7 Dec · Sam");
  await expect(rows.nth(1).getByRole("button", { name: /^(Edit|Delete)/ })).toHaveCount(0);
  await expect(rows.nth(1).getByRole("button", { name: /^Highlight/ })).toBeEnabled();

  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await noSidewaysScroll(page);
  await expect(page).toHaveScreenshot(`community-logged-${info.project.name}.png`, {
    fullPage: true,
  });

  // The screenshot opens big.
  await mine.getByRole("button", { name: /^See the screenshot/ }).click();
  const big = page.getByRole("dialog", { name: "Screenshot" });
  await expect(big.getByRole("img", { name: /^Screenshot: Replied to a thread/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(big).toHaveCount(0);

  // Edit reopens Log work with the log in it.
  await mine.getByRole("button", { name: /^Edit/ }).click();
  const edit = page.getByRole("dialog", { name: "Edit logged work" });
  await expect(edit.getByRole("textbox", { name: "What did you do?" })).toHaveValue(
    "Replied to a thread asking how long the first dose takes to work",
  );
  await expect(edit.getByRole("textbox", { name: /Link/ })).toHaveValue(
    "https://x.com/obuhealth/status/1874012345678901234",
  );
  await edit.getByRole("button", { name: "Cancel" }).click();

  // Last week's report is finalized: read only, and it says why.
  await week.selectOption("2026-11-30");
  await expect(
    page.getByText("This week’s report is finalized, so its logs can’t change."),
  ).toBeVisible();
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0).getByRole("button", { name: /^(Edit|Delete)/ })).toHaveCount(0);
  await expect(rows.nth(0).getByRole("button", { name: /^Highlight/ })).toBeDisabled();
  if (info.project.name === "mobile-390")
    await expect(page).toHaveScreenshot("community-logged-final-mobile-390.png", {
      fullPage: true,
    });
});

test("Logged with nothing this week: says so, and Log opens Log work (M25d)", async ({
  page,
}, info) => {
  await page.clock.setFixedTime(NOW);
  await setup(page, TERMS, POSTS, RUN);
  await stubLogged(page, []);
  await ready(page, "/community");
  await page.getByRole("radio", { name: "Logged (0)" }).click();
  await expect(page.getByRole("heading", { name: "Nothing logged this week" })).toBeVisible();
  if (info.project.name === "mobile-390") {
    await tapTargetsOk(page);
    await expect(page).toHaveScreenshot("community-logged-empty-mobile-390.png", {
      fullPage: true,
    });
  }
  await page.locator("#main").getByRole("button", { name: "Log", exact: true }).last().click();
  await expect(page.getByRole("dialog", { name: "Log work" })).toBeVisible();
});

test("This week › Add time: general work saves for the week report (15 Dec)", async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await setup(page, TERMS, POSTS, RUN);
  const posted: Record<string, unknown>[] = [];
  await page.route("**/rest/v1/community_time**", (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      const body = JSON.parse(req.postData() ?? "{}") as Record<string, unknown>;
      posted.push(body);
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ id: "t-new", ...body }),
      });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
  });
  await ready(page, "/community");

  await page
    .getByRole("region", { name: "This week" })
    .getByRole("button", { name: "Add time" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Add time" });
  await expect(dialog).toBeVisible();
  // Nothing filled in: it says what's missing instead of saving.
  await dialog.getByRole("button", { name: "Add time" }).click();
  await expect(dialog.getByText("Add how long it took.")).toBeVisible();
  expect(posted).toHaveLength(0);

  await dialog.getByLabel("Minutes").fill("30");
  await dialog.getByLabel(/Note/).fill("Read the week's threads");
  await dialog.getByRole("button", { name: "Add time" }).click();
  await expect(page.getByText("Time added. It counts in this week’s report.")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(posted).toHaveLength(1);
  expect(posted[0]).toMatchObject({
    person: TEAMMATE_ID,
    done_on: "2026-12-08",
    minutes: 30,
    note: "Read the week's threads",
  });
});

test("platform filter: All · Instagram · Reddit · X with counts, remembered", async ({
  page,
}, info) => {
  test.skip(info.project.name === "tablet-768", "behaviour check on phone and desktop");
  await page.clock.setFixedTime(NOW);
  await setup(page, TERMS, POSTS, RUN);
  await ready(page, "/community");
  const platform = page.getByRole("radiogroup", { name: "Platform" });
  await expect(platform.getByRole("radio", { name: "All (3)" })).toBeChecked();
  await expect(platform.getByRole("radio", { name: "Instagram (1)" })).toBeVisible();
  await expect(platform.getByRole("radio", { name: "X (1)" })).toBeVisible();
  await platform.getByRole("radio", { name: "Reddit (1)" }).click();
  const list = page.getByRole("list", { name: "New posts" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list).toContainText("r/Semaglutide");
  // Only Reddit's terms stay as chips.
  const chips = page.getByRole("list", { name: "Watch terms" });
  await expect(chips.getByRole("button", { name: /#glp1/ })).toHaveCount(0);
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await noSidewaysScroll(page);

  await page.reload();
  await expect(
    page.getByRole("radiogroup", { name: "Platform" }).getByRole("radio", { name: "Reddit (1)" }),
  ).toBeChecked();
});

/** draft-comment: a fixed comment per mode; records each call's body. */
async function stubDraft(page: Page) {
  const calls: { postId: string; mode: string; current: string }[] = [];
  const TEXT: Record<string, string> = {
    draft:
      "Mornings got easier for a lot of people around week three. Glad it’s happening for you too!",
    shorter: "Glad mornings got easier!",
    warmer: "So glad mornings feel easier now. That’s a real win.",
    question: "Glad mornings got easier! What helped most?",
    rewrite: "Week three is often when it settles. Thanks for sharing how it went.",
  };
  await page.route("**/functions/v1/draft-comment**", (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    calls.push({ postId: body.postId, mode: body.mode, current: body.current });
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        draft: { text: TEXT[body.mode], mode: body.mode, at: NOW.toISOString(), by: FATIMA },
      }),
    });
  });
  return calls;
}

/** No real pop-ups or clipboard in tests: window.open and writeText are recorded on window. */
async function recordCopyAndOpen(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __opened: string[]; __copied: string[] };
    w.__opened = [];
    w.__copied = [];
    window.open = (url?: string | URL) => {
      w.__opened.push(String(url));
      return null;
    };
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (t: string) => void w.__copied.push(t) },
    });
  });
}

test("open a post: Blip drafts, Shorter, Copy and open post, mark as commented, reply link + star, Undo", async ({
  page,
}, info) => {
  await page.clock.setFixedTime(NOW);
  await recordCopyAndOpen(page);
  // The stub keeps each change, like the database: the refetch after a change must agree with it.
  const posts = structuredClone(POSTS);
  await setup(page, TERMS, posts, RUN);
  const drafts = await stubDraft(page);
  const rpc: Record<string, string>[] = [];
  await page.route("**/rest/v1/rpc/set_community_status", (route) => {
    const call = JSON.parse(route.request().postData() ?? "{}");
    rpc.push(call);
    const p = posts.find((x) => x.id === call.p_post);
    if (p) Object.assign(p, { status: call.p_status, status_by: FATIMA, status_at: ago(0) });
    return route.fulfill({ status: 204, body: "" });
  });
  // The reply link and the star (week report, 25a).
  const extras: { p_post: string; p_reply_url: string | null; p_highlight: boolean }[] = [];
  await page.route("**/rest/v1/rpc/set_community_extras", (route) => {
    const call = JSON.parse(route.request().postData() ?? "{}");
    extras.push(call);
    const p = posts.find((x) => x.id === call.p_post);
    if (p) Object.assign(p, { reply_url: call.p_reply_url, highlight: call.p_highlight });
    return route.fulfill({ status: 204, body: "" });
  });
  await ready(page, "/community");

  await page.getByRole("button", { name: /side effects finally eased/ }).click();
  const where =
    info.project.name === "desktop-1440"
      ? page.getByRole("complementary", { name: "The post" })
      : page.getByRole("dialog", { name: "@first_timer on Instagram" });
  const box = where.getByRole("textbox", { name: /Comment to post/ });
  await expect(box).toHaveValue(/Mornings got easier for a lot of people/);
  expect(drafts[0]).toEqual({ postId: "p1", mode: "draft", current: "" });
  await expect(where.getByText("Helpful first, no hard sell.")).toBeVisible();
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`community-post-${info.project.name}.png`);

  // Shorter works on the text as it is now (edits included).
  await box.fill("My own edit, kept long enough to shorten.");
  await where.getByRole("button", { name: "Shorter" }).click();
  await expect(box).toHaveValue("Glad mornings got easier!");
  expect(drafts[1]).toEqual({
    postId: "p1",
    mode: "shorter",
    current: "My own edit, kept long enough to shorten.",
  });

  await where.getByRole("button", { name: "Copy and open post" }).click();
  await expect(page.getByText("Copied. Paste it as your comment.")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).toEqual(
    ["Glad mornings got easier!"],
  );
  expect(await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual(
    ["https://example.com/p1"],
  );

  await where.getByRole("button", { name: "Mark as commented" }).click();
  await expect
    .poll(() => rpc)
    .toEqual([{ p_post: "p1", p_status: "commented", p_comment: "Glad mornings got easier!" }]);
  await expect(page.getByRole("radio", { name: "New (2)" })).toBeChecked();
  // 25a / M25a: the post stays open, with the optional reply link and the star for the week report.
  await expect(where.getByText(/^Commented by Fatima/)).toBeVisible();
  const link = where.getByRole("textbox", { name: /Link to your reply/ });
  await expect(link).toBeVisible();
  await link.fill("reddit.com/r/x/comments/1");
  await link.press("Enter");
  await expect
    .poll(() => extras)
    .toEqual([
      { p_post: "p1", p_reply_url: "https://reddit.com/r/x/comments/1", p_highlight: false },
    ]);
  await expect(link).toHaveValue("https://reddit.com/r/x/comments/1");
  await expect(where.getByRole("img", { name: "Saved" })).toBeVisible();
  const star = where.getByRole("switch", { name: /Highlight in this week’s report/ });
  await star.click();
  await expect(star).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => extras.at(-1)?.p_highlight).toBe(true);
  // A link with a space is refused before anything is sent.
  await link.fill("not a link");
  await link.press("Enter");
  await expect(where.getByText("A link can’t have spaces.")).toBeVisible();
  expect(extras).toHaveLength(2);
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await noSidewaysScroll(page);

  if (info.project.name === "desktop-1440") {
    // Desktop: the toast's Undo puts it back to New.
    await expect(page.getByText("Marked as commented")).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
  } else {
    // Phone / tablet: no toast behind the sheet; the sheet's own Move back to New undoes it.
    await expect(page.getByText("Marked as commented")).toHaveCount(0);
    await where.getByRole("button", { name: "Move back to New" }).click();
  }
  await expect.poll(() => rpc.length).toBe(2);
  expect(rpc[1]).toEqual({ p_post: "p1", p_status: "new" });

  if (info.project.name === "desktop-1440") {
    // The panel closes with its X, and the feed takes the full width again (10 Dec).
    await where.getByRole("button", { name: "Close" }).click();
    await expect(where).toHaveCount(0);
  }
});

test("Blip can't draft (Groq busy): Blip says so, Try again works", async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await setup(page, TERMS, POSTS, RUN);
  let calls = 0;
  await page.route("**/functions/v1/draft-comment**", (route) => {
    calls += 1;
    return calls === 1
      ? route.fulfill({
          status: 429,
          contentType: "application/json",
          body: JSON.stringify({ error: "rate_limited", retryAfter: 30, scope: "minute" }),
        })
      : route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            draft: {
              text: "Thanks for sharing this.",
              mode: "draft",
              at: NOW.toISOString(),
              by: null,
            },
          }),
        });
  });
  await ready(page, "/community");
  await page.getByRole("button", { name: /first day of a new dose/ }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Groq asked me to slow down" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("textbox", { name: /Comment to post/ })).toHaveValue(
    "Thanks for sharing this.",
  );
  await expect(page.getByText("Reddit removes comments that read like ads.")).toBeVisible();
});

test("while Find posts runs: Blip scans with the progress line; few posts → a hint", async ({
  page,
}) => {
  await setup(page, TERMS);
  const calls = await stubFind(page);
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  await page.route("**/functions/v1/community-task**", async (route) => {
    const { taskId } = JSON.parse(route.request().postData() ?? "{}");
    calls.push(`task ${taskId}`);
    if (taskId === 2) await gate;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        taskId,
        status: "done",
        found: 1,
        newPosts: 1,
        credits: 1,
        errorCode: null,
      }),
    });
  });
  await page.route("**/functions/v1/community-finish**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "done",
        found: 2,
        newPosts: 2,
        creditsUsed: 3,
        credits: null,
        problems: [],
        finishedAt: "2026-12-08T14:20:00Z",
      }),
    }),
  );
  await ready(page, "/community");
  await page.getByRole("button", { name: "Find posts" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Find posts" }).click();
  const status = page.getByRole("status").filter({ hasText: "Finding posts…" });
  await expect(status).toContainText("1 of 3 searches · 1 new post so far");
  // The live checklist: ✓ what the first term found, the spinner on the second, the third waiting.
  const searches = page.getByRole("list", { name: "Searches" });
  await expect(searches.getByRole("listitem").nth(0)).toContainText("#glp1");
  await expect(searches.getByRole("listitem").nth(0)).toContainText("1 post · 1 new");
  await expect(searches.getByRole("listitem").nth(1)).toContainText("looking…");
  await expect(searches.getByRole("listitem").nth(2)).toContainText("waiting");
  await expect(page).toHaveScreenshot(`community-finding-${test.info().project.name}.png`);
  release();
  await expect(page.getByText("Found 2 new posts")).toBeVisible();
  await expect(
    page.getByText("3 credits used · Add more terms or a subreddit to find more."),
  ).toBeVisible();
});

/**
 * Two saved pulls: #mealprep rises (1 → 3 posts), #wellness is steady on 2. The client's own account (c-self)
 * uses #ourrecipes on 2 posts: "Your hashtags" only, never a competitor suggestion.
 */
async function stubPulls(page: Page) {
  await page.route("**/rest/v1/competitors**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        { id: "c-a", name: "Hers", initials: "He", instagram_handle: "hers" },
        { id: "c-b", name: "Ro", initials: "Ro", instagram_handle: "ro" },
        {
          id: "c-self",
          name: "OBU Health",
          initials: "OB",
          instagram_handle: "obu",
          is_self: true,
        },
      ]),
    }),
  );
  const pulls = [
    { id: "pull-new", started_at: "2026-12-07T10:00:00Z", status: "done", carried: null },
    { id: "pull-old", started_at: "2026-11-30T10:00:00Z", status: "done", carried: null },
  ];
  const p = (id: string, competitor_id: string, platform: string, hashtags: string[]) => ({
    id,
    competitor_id,
    platform,
    external_id: id,
    url: `https://example.com/${id}`,
    posted_at: "2026-12-05T10:00:00Z",
    format: "image",
    caption: "",
    hashtags,
    likes: 10,
    comments: 1,
    views: null,
    shares: null,
    counts_hidden: false,
    thumbnail_path: null,
  });
  const POSTS_BY_PULL: Record<string, unknown[]> = {
    "pull-new": [
      p("n1", "c-a", "instagram", ["mealprep", "wellness"]),
      p("n2", "c-b", "instagram", ["mealprep", "wellness"]),
      p("n3", "c-a", "instagram", ["mealprep"]),
      p("s1", "c-self", "instagram", ["ourrecipes"]),
      p("s2", "c-self", "instagram", ["ourrecipes", "fyp"]),
    ],
    "pull-old": [
      p("o1", "c-a", "instagram", ["mealprep", "wellness"]),
      p("o2", "c-b", "instagram", ["wellness"]),
    ],
  };
  await page.route("**/rest/v1/pulls**", (route) => {
    const url = decodeURIComponent(route.request().url());
    const one = url.match(/[?&]id=eq\.([\w-]+)/)?.[1];
    const body = url.includes("status=eq.running")
      ? null
      : one
        ? (pulls.find((x) => x.id === one) ?? null)
        : pulls;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
  await page.route("**/rest/v1/posts**", (route) => {
    const url = decodeURIComponent(route.request().url());
    const id = url.match(/pull_id=eq\.([\w-]+)/)?.[1] ?? "";
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(POSTS_BY_PULL[id] ?? []),
    });
  });
}

test("Worth watching (21c): one ranked list with reasons, filter, +, Ask Blip; Google below", async ({
  page,
}, info) => {
  const writes = await setup(page, []);
  await stubPulls(page);
  const trends: string[] = [];
  // The function saves each check for the team (community_trends); the page reads it back from there.
  const savedChecks: unknown[] = [];
  await page.route("**/rest/v1/community_trends**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(savedChecks),
    }),
  );
  await page.route("**/functions/v1/community-trends**", (route) => {
    trends.push(JSON.parse(route.request().postData() ?? "{}").keyword);
    const rising = [
      { query: "high protein meal prep", growth: "Breakout", breakout: true },
      { query: "meal prep for beginners", growth: "+250%", breakout: false },
    ];
    savedChecks.push({
      keyword: "meal prep",
      rising,
      low_volume: false,
      credits_used: 5,
      checked_at: NOW.toISOString(),
      checked_by: TEAMMATE_ID,
    });
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        keyword: "meal prep",
        rising,
        lowVolume: false,
        creditsUsed: 5,
        checkedAt: NOW.toISOString(),
        cached: false,
      }),
    });
  });
  // Blip's ideas (10 Dec): saved per client by the function; only checked subreddits come back.
  const ideaCalls: unknown[] = [];
  let savedIdeas: unknown = null;
  const IDEAS = [
    { kind: "hashtag", term: "highprotein", pillar: "Meal prep" },
    { kind: "subreddit", term: "Semaglutide", pillar: "First weeks", weekPosts: 25, members: null },
  ];
  await page.route("**/rest/v1/community_ideas**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(savedIdeas),
    }),
  );
  await page.route("**/functions/v1/community-ideas**", (route) => {
    ideaCalls.push(JSON.parse(route.request().postData() ?? "{}"));
    savedIdeas = {
      ideas: IDEAS,
      credits_used: 1,
      made_at: NOW.toISOString(),
      made_by: TEAMMATE_ID,
    };
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ideas: IDEAS,
        creditsUsed: 1,
        madeAt: NOW.toISOString(),
        unchecked: 0,
      }),
    });
  });
  await ready(page, "/community");

  // Phones: Worth watching opens as a bottom sheet; tablet and desktop: its own card.
  const mobile = phone(info.project.name);
  if (mobile) await page.getByRole("button", { name: /^Worth watching/ }).click();
  const panel = mobile
    ? page.getByRole("dialog", { name: "Worth watching" })
    : page.getByRole("region", { name: "Worth watching" });
  const worth = panel.getByRole("list", { name: "Worth watching" });
  // Ranked: rising in competitors' posts, then the client's own, then competitors' most used.
  await expect(worth.getByRole("listitem")).toHaveText([
    /#mealprep.*Competitors used it 3 times in the latest pull, up from 1/,
    /#ourrecipes.*Your best hashtag: 11 likes and comments per post/,
    /#wellness.*Competitors used it 2 times in the latest pull/,
  ]);
  await panel.getByRole("radio", { name: "Yours" }).click();
  await expect(worth.getByRole("listitem")).toHaveCount(1);
  await panel.getByRole("radio", { name: "All" }).click();

  // + watches it at once, where it was seen.
  await worth.getByRole("button", { name: "Watch #mealprep on Instagram" }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(JSON.parse(writes[0].body ?? "[]")).toEqual([
    {
      client_id: expect.any(String),
      platform: "instagram",
      kind: "hashtag",
      term: "mealprep",
      source: "blip",
      sort: "newest",
    },
  ]);
  await expect(worth.getByRole("listitem")).toHaveCount(2);

  // Blip's ideas only on a button press (Groq is free; checking communities costs up to 3 credits).
  expect(ideaCalls).toEqual([]);
  await panel.getByRole("button", { name: /Ask Blip for more ideas/ }).click();
  await expect(worth.getByRole("listitem")).toHaveText([
    /#ourrecipes/,
    /r\/Semaglutide.*A community about First weeks, 25\+ posts this week/,
    /#wellness/,
    /#highprotein.*Blip’s idea for Meal prep/,
  ]);
  expect(ideaCalls).toHaveLength(1);
  await panel.getByRole("radio", { name: "Blip" }).click();
  await expect(
    panel.getByText(/Ideas from .* by Fatima · 1 credit to check communities/),
  ).toBeVisible();
  if (mobile) {
    await tapTargetsOk(page);
    await expect(page).toHaveScreenshot(`community-worth-sheet-${info.project.name}.png`);
  }
  await worth.getByRole("button", { name: "Watch r/Semaglutide on Reddit" }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(JSON.parse(writes[1].body ?? "[]")[0]).toMatchObject({
    platform: "reddit",
    kind: "subreddit",
    term: "Semaglutide",
  });
  await panel.getByRole("radio", { name: "All" }).click();
  if (mobile) {
    await page.getByRole("button", { name: "Done" }).click();
    await expect(panel).toBeHidden();
  }

  // Watched rows carry where they came from.
  const watching = page.getByRole("list", { name: "Watching" });
  await expect(watching.getByRole("listitem").filter({ hasText: "#mealprep" })).toContainText(
    "Rising",
  );
  await expect(watching.getByRole("listitem").filter({ hasText: "r/Semaglutide" })).toContainText(
    "Blip",
  );

  // Google: only on a button press, its cost said; + watches a search as a phrase on TikTok and Reddit.
  expect(trends).toEqual([]);
  await page.getByLabel("A term to check on Google Trends").fill("meal prep");
  await page.getByRole("button", { name: "Check Google Trends for meal prep (5 credits)" }).click();
  const results = page.getByRole("list", { name: "Rising searches for meal prep" });
  await expect(results.getByText("Breakout")).toBeVisible();
  expect(trends).toEqual(["meal prep"]);
  if (mobile) await tapTargetsOk(page);
  await noSidewaysScroll(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page).toHaveScreenshot(`community-suggest-${info.project.name}.png`, {
    fullPage: true,
  });
  await results
    .getByRole("button", { name: "Watch “high protein meal prep” on TikTok and Reddit" })
    .click();
  await expect.poll(() => writes.length).toBe(3);
  expect(
    JSON.parse(writes[2].body ?? "[]").map(
      (t: { platform: string; kind: string; term: string }) => `${t.platform}:${t.kind}:${t.term}`,
    ),
  ).toEqual(["tiktok:search:high protein meal prep", "reddit:search:high protein meal prep"]);
  await expect(results.getByLabel("high protein meal prep is on the watchlist")).toBeVisible();
});

test("Show first: Newest or Top per term, saved at once; Instagram has no Top (10 Dec)", async ({
  page,
}, info) => {
  test.skip(
    info.project.name !== "desktop-1440",
    "data behaviour; the layout is in the screenshots",
  );
  const writes = await setup(page, TERMS);
  await ready(page, "/community?watchlist");
  const show = (label: string) => page.getByRole("radiogroup", { name: `Show first for ${label}` });
  await expect(show("#glp1").getByRole("radio", { name: "Top" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await show("r/Semaglutide").getByRole("radio", { name: "Top" }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].method).toBe("PATCH");
  expect(decodeURIComponent(writes[0].url)).toContain("id=in.(t2)");
  expect(JSON.parse(writes[0].body ?? "{}")).toEqual({ sort: "top" });
  await expect(show("r/Semaglutide").getByRole("radio", { name: "Top" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(page.getByText("About 7 credits per Find posts")).toBeVisible();
});

test("Google Trends checks are shared by the team for 7 days (9 Dec)", async ({ page }, info) => {
  test.skip(
    info.project.name !== "desktop-1440",
    "data behaviour; the layout is in the 21c screenshots",
  );
  // "2 days ago" must stay inside the 7 days whatever today's date is.
  await page.clock.setFixedTime(NOW);
  await setup(page, []);
  await stubPulls(page);
  const calls: string[] = [];
  await page.route("**/functions/v1/community-trends**", (route) => {
    calls.push(JSON.parse(route.request().postData() ?? "{}").keyword);
    return route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
  });
  // Fatima checked "glp1 diet" for this client 2 days ago.
  await page.route("**/rest/v1/community_trends**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        {
          keyword: "glp1 diet",
          rising: [{ query: "glp1 diet plan", growth: "+180%", breakout: false }],
          low_volume: false,
          credits_used: 5,
          checked_at: new Date(NOW.getTime() - 2 * 86_400_000).toISOString(),
          checked_by: TEAMMATE_ID,
        },
      ]),
    }),
  );
  await ready(page, "/community");

  // The team's check shows at once, with who ran it; showing it again is free.
  const results = page.getByRole("list", { name: "Rising searches for glp1 diet" });
  await expect(results.getByText("+180%")).toBeVisible();
  await expect(page.getByText(/“glp1 diet” checked .* by Fatima · US, last 7 days/)).toBeVisible();
  const box = page.getByLabel("A term to check on Google Trends");
  await expect(box).toHaveValue("glp1 diet");
  await box.fill("GLP1 Diet");
  await page
    .getByRole("button", {
      name: "Show the team’s Google Trends check for GLP1 Diet (already checked, free)",
    })
    .click();
  await expect(results).toBeVisible();

  // A new keyword costs 5 credits (and only then goes to the function).
  await box.fill("ozempic");
  await expect(
    page.getByRole("button", { name: "Check Google Trends for ozempic (5 credits)" }),
  ).toBeVisible();
  expect(calls).toEqual([]);
});
