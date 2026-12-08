import { expect, test, type Page } from "@playwright/test";
import { noSidewaysScroll, ready, signInAs, stubSupabase, tapTargetsOk } from "./helpers";

/*
 * Slice 19b: Community watchlist (Figma 21b) and the Engage group in the nav. watch_terms is stubbed.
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

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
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
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => writes.map((w) => w.method)).toEqual(["DELETE"]);
  expect(decodeURIComponent(writes[0].url)).toContain("id=in.(t3)");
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
