import { expect, test, type Page } from "@playwright/test";
import { noSidewaysScroll, ready, signInAs, stubSupabase, tapTargetsOk } from "./helpers";

/*
 * Slice 19b: Community watchlist (Figma 21b) and the Engage group in the nav. watch_terms is stubbed.
 * Slice 19c: Find posts (cost first, like Refresh); community-start / -task / -finish are stubbed.
 */

const TERMS = [
  {
    id: "t1",
    platform: "instagram",
    kind: "hashtag",
    term: "glp1",
    source: "person",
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
    status: "unchecked",
    last_found_at: null,
    created_at: "2026-12-08T10:02:00Z",
  },
];

async function setup(page: Page, terms: unknown[]) {
  await stubSupabase(page);
  const writes: { method: string; url: string; body: string | null }[] = [];
  await page.route("**/rest/v1/watch_terms**", (route) => {
    const req = route.request();
    if (req.method() === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(terms),
      });
    }
    writes.push({ method: req.method(), url: req.url(), body: req.postData() });
    return route.fulfill({ status: req.method() === "POST" ? 201 : 204, body: "" });
  });
  await signInAs(page);
  return writes;
}

/** community-start (preview, then start), community-task and community-finish. Returns the calls made. */
async function stubFind(page: Page) {
  const calls: string[] = [];
  const credits = { remaining: 588, plan: 1000, periodStart: null, resetsAt: null };
  await page.route("**/functions/v1/community-start**", (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    calls.push(body.preview ? "preview" : "start");
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: body.preview ? "preview" : "started",
        estimate: 7,
        terms: 3,
        credits,
        lastRun: null,
        ...(body.preview ? {} : { runId: "run-1", taskIds: [1, 2, 3] }),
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

test("first visit: the watchlist like 21b; add terms, see the cost, save", async ({
  page,
}, info) => {
  const writes = await setup(page, []);
  await ready(page, "/community");
  await expect(page.getByRole("heading", { name: "Community", level: 1 })).toBeVisible();
  await expect(page.getByText("Pick where OBU Health’s people talk.")).toBeVisible();
  await expect(page.getByText("Pick at least one to find posts")).toBeVisible();

  const input = page.getByLabel("A hashtag, search term or subreddit");
  await input.fill("#glp1");
  await page.getByRole("button", { name: "Add" }).click();
  // r/… switches the picker to Reddit by itself.
  await input.fill("r/Semaglutide");
  await input.press("Enter");
  await expect(page.getByRole("button", { name: "Platform: Reddit" })).toBeVisible();
  // Reddit has no hashtags.
  await input.fill("#nope");
  await input.press("Enter");
  await expect(page.getByRole("alert")).toHaveText(/Reddit has no hashtags/);
  await input.fill("");

  await page.getByRole("button", { name: "Platform: Reddit" }).click();
  await page.getByRole("option", { name: "X" }).click();
  await input.fill('"compounded semaglutide"');
  await input.press("Enter");
  await expect(page.getByText("3 picked · about 7 credits each time you find posts")).toBeVisible();

  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await noSidewaysScroll(page);
  await expect(page).toHaveScreenshot(`community-watchlist-${info.project.name}.png`, {
    fullPage: true,
  });

  // Unpicking a chip drops it from the cost.
  await page.getByRole("button", { name: "#glp1 on Instagram" }).click();
  await expect(page.getByText("2 picked · about 6 credits each time you find posts")).toBeVisible();
  await page.getByRole("button", { name: "#glp1 on Instagram" }).click();

  await stubFind(page);
  await page.getByRole("button", { name: "Save and find posts" }).click();
  await expect.poll(() => writes.length).toBe(1);
  // Saving opens Find posts with the cost first.
  await expect(page.getByRole("dialog", { name: "Find new posts?" })).toBeVisible();
  const body = JSON.parse(writes[0].body ?? "[]");
  expect(
    body.map(
      (t: { platform: string; kind: string; term: string }) => `${t.platform}:${t.kind}:${t.term}`,
    ),
  ).toEqual([
    "instagram:hashtag:glp1",
    "reddit:subreddit:Semaglutide",
    "x:search:compounded semaglutide",
  ]);
});

test("with terms: the feed page, and Watchlist opens the saved list", async ({ page }) => {
  const writes = await setup(page, TERMS);
  await ready(page, "/community");
  await expect(page.getByText("Conversations to join for OBU Health")).toBeVisible();
  await expect(page.getByRole("heading", { name: "No posts yet" })).toBeVisible();
  await page.getByRole("button", { name: "Watchlist" }).click();
  await expect(page.getByRole("button", { name: "r/Semaglutide on Reddit" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByText("3 picked · about 7 credits each time you find posts")).toBeVisible();
  await noSidewaysScroll(page);

  // Unpick and save → one delete.
  await page.getByRole("button", { name: '"compounded semaglutide" on X' }).click();
  await page.getByRole("button", { name: "Save and find posts" }).click();
  await expect.poll(() => writes.map((w) => w.method)).toEqual(["DELETE"]);
  expect(decodeURIComponent(writes[0].url)).toContain("id=in.(t3)");
});

test("Find posts: the cost first, then every term once, then a toast", async ({ page }, info) => {
  await setup(page, TERMS);
  const calls = await stubFind(page);
  await ready(page, "/community");
  await page.getByRole("button", { name: "Find posts" }).click();
  const dialog = page.getByRole("dialog", { name: "Find new posts?" });
  await expect(dialog.getByText("About 7 credits")).toBeVisible();
  await expect(dialog.getByText("about 581")).toBeVisible();
  expect(calls).toEqual(["preview"]); // nothing charged yet
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`community-find-${info.project.name}.png`);

  await dialog.getByRole("button", { name: "Find posts" }).click();
  await expect(page.getByText("Found 4 new posts")).toBeVisible();
  await expect(page.getByText("7 credits used")).toBeVisible();
  expect(calls).toEqual(["preview", "start", "task 1", "task 2", "task 3", "finish"]);
});

test("watchlist: X shows the exact-phrase hint", async ({ page }) => {
  await setup(page, []);
  await ready(page, "/community");
  await expect(page.getByText("X works best with exact phrases.")).toHaveCount(0);
  await page.getByRole("button", { name: "Platform: Instagram" }).click();
  await page.getByRole("option", { name: "X" }).click();
  await expect(page.getByText("X works best with exact phrases.")).toBeVisible();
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
