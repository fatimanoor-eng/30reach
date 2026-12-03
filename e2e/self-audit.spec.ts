import { expect, test, type Page } from "@playwright/test";
import {
  appUrl,
  noSidewaysScroll,
  OBU_PLATFORMS,
  signInAs,
  stubSupabase,
  tapTargetsOk,
} from "./helpers";
import { COMPETITORS, makePosts, NOW } from "./overview-fixtures";

/*
 * Self-audit, "us vs them" (2 Dec 2026, Figma 06e–06f / M06e): the client's own accounts are a self row
 * in competitors and show as "You": in its real place on the boards (tinted, with a summary line), the
 * first compare chip, top posts and What's new. No accounts → a calm note. Refresh shows their cost.
 */
test.use({ timezoneId: "UTC" });

const json = (body: unknown) => ({
  status: 200,
  contentType: "application/json",
  body: JSON.stringify(body),
});
const LATEST = { id: "pull-new", started_at: "2026-11-16T16:20:00Z", status: "done" };
const PREVIOUS = { id: "pull-old", started_at: "2026-11-06T10:00:00Z", status: "done" };
const SELF = {
  id: "c-self",
  name: "OBU Health",
  initials: "OB",
  is_self: true,
  instagram_handle: "obuhealth",
  tiktok_handle: "obuhealth",
  linkedin_url: null,
  facebook_url: null,
};

/** OBU's own posts: LifeMD's, a bit stronger (so You land mid-table), as the client's. */
function selfPosts(pullId: string, start: string, prefix = "") {
  return makePosts(pullId, new Date(start), { boost: { "c-lifemd": 1.25 }, prefix })
    .filter((p) => p.competitor_id === "c-lifemd")
    .map((p) => ({
      ...p,
      id: `${p.id}-self`,
      competitor_id: SELF.id,
      external_id: `self-${p.external_id}`,
      caption: "How OBU’s clinicians check in every week #glp1",
    }));
}

async function setup(
  page: Page,
  opts: { self?: boolean; accounts?: boolean; firstPull?: boolean } = {},
) {
  const { self = true, accounts = true, firstPull = false } = opts;
  await page.clock.setFixedTime(NOW);
  await stubSupabase(page);
  await signInAs(page);
  await page.route("**/rest/v1/client_platforms**", (r) =>
    r.fulfill(
      json(
        accounts
          ? OBU_PLATFORMS
          : OBU_PLATFORMS.map((p) => ({ ...p, account_handle: null, account_url: null })),
      ),
    ),
  );
  await page.route("**/rest/v1/competitors**", (r) =>
    r.fulfill(json([...(self ? [SELF] : []), ...COMPETITORS])),
  );
  await page.route("**/rest/v1/pulls**", (r) =>
    r.fulfill(json(r.request().url().includes("status=eq.running") ? null : [LATEST, PREVIOUS])),
  );
  const postsByPull: Record<string, unknown[]> = {
    [LATEST.id]: [
      ...makePosts(LATEST.id, new Date(LATEST.started_at), { boost: { "c-hims": 1.6 } }),
      ...(self ? selfPosts(LATEST.id, LATEST.started_at) : []),
    ],
    [PREVIOUS.id]: [
      ...makePosts(PREVIOUS.id, new Date(PREVIOUS.started_at), { boost: { "c-hers": 1.4 } }),
      // Two of OBU's posts were already there; the rest are new since the last pull.
      ...(self && !firstPull ? selfPosts(PREVIOUS.id, LATEST.started_at).slice(0, 2) : []),
    ],
  };
  await page.route("**/rest/v1/posts**", (r) => {
    const pullId = new URL(r.request().url()).searchParams.get("pull_id")?.replace("eq.", "") ?? "";
    return r.fulfill(json(postsByPull[pullId] ?? []));
  });
  await page.route("**/rest/v1/pull_tasks**", (r) =>
    r.fulfill(
      json(
        [SELF.id, ...COMPETITORS.map((c) => c.id)].flatMap((id, i) =>
          ["pull-new", "pull-old"].flatMap((pull_id) =>
            ["instagram", "tiktok"].map((platform) => ({
              pull_id,
              competitor_id: id,
              platform,
              followers: 20_000 + i * 15_000,
              error_code: null,
            })),
          ),
        ),
      ),
    ),
  );
}

async function ready(page: Page, path = "/overview") {
  await page.goto(appUrl(path));
  await page.locator("h1").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

test("06e–06f Overview: You in your real place, summary line, first chip, What's new", async ({
  page,
}, info) => {
  await setup(page);
  await ready(page);

  // 06f: the client is the first chip, tagged YOU.
  const pills = page.getByRole("group", { name: "Brands" }).getByRole("button");
  await expect(pills.nth(1)).toContainText("OBU Health");
  await expect(pills.nth(1)).toContainText("You");

  // 06e: "You" sits in its real place (not pinned), tinted, with where you rank under the title.
  const board = page.locator("section", {
    has: page.getByRole("heading", { name: "Leaderboard" }),
  });
  const line = board.getByText(
    isPhone(page)
      ? /^\d+(st|nd|rd|th) of 7 on engagement$/
      : /You’re .+ of 7 on engagement vs\. average/,
  );
  await expect(line).toBeVisible();
  const you = isPhone(page) ? board.locator("li.bg-tint-you") : board.locator("tr.bg-tint-you");
  await expect(you).toHaveCount(1);
  await expect(you).toContainText("OBU Health");
  await expect(you).toContainText("You");
  const rank = Number((await you.locator(".font-mono").first().textContent())?.trim());
  expect(rank).toBeGreaterThan(1);
  await expect(line).toContainText(
    `${["", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th"][rank]}`,
  );

  // What's new: your news first, then the competitors'.
  await expect(page.getByRole("region", { name: "What's new since the last pull" })).toContainText(
    /You: \d+ new posts?.*Competitors: \d+ new posts?/,
  );
  // No accounts note: OBU has accounts, so none.
  await expect(page.getByText("Add your accounts in Client settings")).toHaveCount(0);

  await noSidewaysScroll(page);
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await expect(board).toHaveScreenshot(`self-audit-board-${info.project.name}.png`);
});

test("your first pull says 'First pull', never a move; Hide ours takes your posts out of Top posts", async ({
  page,
}) => {
  await setup(page, { firstPull: true });
  await ready(page);
  const board = page.locator("section", {
    has: page.getByRole("heading", { name: "Leaderboard" }),
  });
  const you = isPhone(page) ? board.locator("li.bg-tint-you") : board.locator("tr.bg-tint-you");
  await expect(you).toContainText("First pull");
  await expect(you).not.toContainText(/[▲▼]/);
  await expect(page.getByRole("region", { name: "What's new since the last pull" })).toContainText(
    "You: first pull",
  );
  // 3 Dec: the competitors on their own line, so their news never reads as yours.
  await expect(
    page
      .getByRole("region", { name: "What's new since the last pull" })
      .getByText(/^Competitors: \d+ new posts?/),
  ).toBeVisible();

  // Top posts (every post, expanded): yours are in by default; "Hide ours" takes them out.
  await ready(page, "/instagram?posts=all");
  const top = page.locator("section", {
    has: page.getByRole("heading", { name: "Top posts on Instagram" }),
  });
  const ours = top.getByText("How OBU’s clinicians check in every week").locator("visible=true");
  await expect(ours.first()).toBeVisible();
  const toggle = top.getByRole("switch", { name: "Hide ours" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.click();
  await expect(ours).toHaveCount(0);
  await toggle.click();
  await expect(ours.first()).toBeVisible();
  await noSidewaysScroll(page);
  if (isPhone(page)) await tapTargetsOk(page);
});

test("06e platform page: the summary follows the sort; compare You vs Hims (06f)", async ({
  page,
}, info) => {
  await setup(page);
  await ready(page, "/instagram");
  const board = page.locator("section", {
    has: page.getByRole("heading", { name: "Leaderboard" }),
  });
  await expect(
    board.getByText(
      isPhone(page)
        ? /^\d+(st|nd|rd|th) of 7 on typical eng\.$/
        : /You’re .+ of 7 on typical engagement$/,
    ),
  ).toBeVisible();
  await board.getByRole("radio", { name: "Engagement rate" }).click();
  await expect(
    board.getByText(
      isPhone(page)
        ? /^\d+(st|nd|rd|th) of 7 on eng\. rate$/
        : /You’re .+ of 7 on typical engagement rate/,
    ),
  ).toBeVisible();

  // Just You: your own posts, labelled "You".
  const pills = page.getByRole("group", { name: "Brands" });
  await pills.getByRole("button", { name: /OBU Health/ }).click();
  // Phones and desktop render different layouts; only one is visible.
  const own = page.getByText("How OBU’s clinicians check in every week").locator("visible=true");
  await expect(own.first()).toBeVisible();
  await expect(
    page
      .locator("article p", { hasText: "OBU Health" })
      .filter({ hasText: "You" })
      .locator("visible=true")
      .first(),
  ).toBeVisible();

  // Compare: You + Hims.
  await pills.getByRole("button", { name: /^Hims/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/OBU Health vs Hims/);
  const chip = pills.getByRole("button", { name: /OBU Health/ });
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await noSidewaysScroll(page);
  await expect(pills).toHaveScreenshot(`self-audit-compare-chips-${info.project.name}.png`);
});

test("no accounts of your own: a calm note linking to Client settings", async ({ page }, info) => {
  await setup(page, { self: false, accounts: false });
  await ready(page);
  const note = page.getByText("Add your accounts in Client settings to see how you compare.");
  await expect(note).toBeVisible();
  const link = page.getByRole("link", { name: "Client settings" });
  await expect(link).toHaveAttribute("href", /\/client-settings$/);
  // No "You" anywhere.
  await expect(page.locator(".bg-tint-you")).toHaveCount(0);
  await noSidewaysScroll(page);
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await expect(page.locator("p", { has: note })).toHaveScreenshot(
    `self-audit-no-accounts-${info.project.name}.png`,
  );
  await link.click();
  await expect(page).toHaveURL(/\/client-settings$/);
});

test("Refresh shows what your own accounts add (06e)", async ({ page }) => {
  await setup(page);
  await page.route("**/functions/v1/pull-start**", (r) =>
    r.fulfill(
      json({
        status: "preview",
        estimate: {
          perPlatform: {
            instagram: { tasks: 7, expected: 42, max: 56 },
            tiktok: { tasks: 7, expected: 28, max: 56 },
          },
          expected: 70,
          max: 112,
        },
        credits: {
          remaining: 588,
          plan: 1000,
          periodStart: null,
          resetsAt: "2026-12-01T12:00:00Z",
        },
        lastPullAt: LATEST.started_at,
        brands: 6,
        pageCap: 4,
        windowDays: 30,
        isTest: false,
        self: { platforms: ["instagram", "tiktok"], credits: { instagram: 6, tiktok: 4 } },
      }),
    ),
  );
  await ready(page);
  await page.getByRole("button", { name: "Refresh" }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Pull the latest posts?" });
  await expect(dialog.getByText("incl. ~6 for your accounts")).toBeVisible();
  await expect(dialog.getByText("incl. ~4 for your accounts")).toBeVisible();
  // Unticked: the usual "keeps" line instead.
  await dialog.getByLabel("TikTok").uncheck();
  await expect(dialog.getByText("incl. ~4 for your accounts")).toHaveCount(0);
});

test("Refresh with no accounts of your own says where to add them", async ({ page }) => {
  await setup(page, { self: false, accounts: false });
  await page.route("**/functions/v1/pull-start**", (r) =>
    r.fulfill(
      json({
        status: "preview",
        estimate: {
          perPlatform: { instagram: { tasks: 6, expected: 36, max: 48 } },
          expected: 36,
          max: 48,
        },
        credits: {
          remaining: 588,
          plan: 1000,
          periodStart: null,
          resetsAt: "2026-12-01T12:00:00Z",
        },
        lastPullAt: LATEST.started_at,
        brands: 6,
        pageCap: 4,
        windowDays: 30,
        isTest: false,
        self: { platforms: [], credits: {} },
      }),
    ),
  );
  await ready(page);
  await page.getByRole("button", { name: "Refresh" }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Pull the latest posts?" });
  await expect(dialog.getByText("Your own accounts aren’t pulled.")).toBeVisible();
  await dialog.getByRole("button", { name: "Add your accounts in Client settings" }).click();
  await expect(page).toHaveURL(/\/client-settings$/);
});
