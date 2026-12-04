import { expect, test, type Page } from "@playwright/test";
import {
  currentPlatform,
  noSidewaysScroll,
  pickPlatform,
  signInAs,
  stubSupabase,
  tapTargetsOk,
  appUrl,
} from "./helpers";
import {
  BRANDS,
  COMPETITORS,
  makeFacebookPosts,
  makeLinkedInPosts,
  makePosts,
  NOW,
  solidPng,
} from "./overview-fixtures";

/*
 * Slice 6 Overview with fixed fake data — nothing reaches Supabase or Firecrawl.
 * Clock pinned to 17 Nov 2026 12:00 UTC, timezone UTC, so "Last pulled" and stale state are stable.
 */
test.use({ timezoneId: "UTC" });

const json = (body: unknown) => ({
  status: 200,
  contentType: "application/json",
  body: JSON.stringify(body),
});
const LATEST = { id: "pull-new", started_at: "2026-11-16T16:20:00Z", status: "done" };
const PREVIOUS = { id: "pull-old", started_at: "2026-11-06T10:00:00Z", status: "done" };

/** [brand, Instagram now, before, TikTok now, before]; Ro's TikTok count is unknown. */
const FOLLOWERS: [string, number, number, number | null, number | null][] = [
  ["c-found", 52_000, 51_400, 18_000, 17_100],
  ["c-hers", 310_000, 311_200, 95_000, 93_000],
  ["c-hims", 412_000, 408_800, 120_000, 121_100],
  ["c-lifemd", 24_000, 24_000, 6_500, 6_300],
  ["c-ro", 61_000, 60_100, null, null],
  ["c-ww", 1_240_000, 1_236_000, 410_000, 404_000],
];
const FOLLOWER_TASKS = FOLLOWERS.flatMap(([id, ig, igBefore, tt, ttBefore]) => [
  {
    pull_id: "pull-new",
    competitor_id: id,
    platform: "instagram",
    followers: ig,
    error_code: null,
  },
  {
    pull_id: "pull-old",
    competitor_id: id,
    platform: "instagram",
    followers: igBefore,
    error_code: null,
  },
  { pull_id: "pull-new", competitor_id: id, platform: "tiktok", followers: tt, error_code: null },
  {
    pull_id: "pull-old",
    competitor_id: id,
    platform: "tiktok",
    followers: ttBefore,
    error_code: null,
  },
]);

async function setup(
  page: Page,
  pulls: (typeof LATEST)[],
  opts: {
    boost?: Record<string, number>;
    counts?: Record<string, number>;
    /** Add LinkedIn posts to the latest pull (Slice 15b). */
    linkedIn?: boolean;
    /** Add Facebook posts (no thumbnails) + pages for WeightWatchers and Ro (Slice 16b). */
    facebook?: boolean;
  } = {},
) {
  await page.clock.setFixedTime(NOW);
  await stubSupabase(page);
  await signInAs(page);
  await page.route("**/rest/v1/competitors**", (r) =>
    r.fulfill(
      json(
        COMPETITORS.map((c) => ({
          ...c,
          facebook_url:
            opts.facebook && (c.id === "c-ww" || c.id === "c-ro")
              ? `https://www.facebook.com/${c.id}`
              : null,
        })),
      ),
    ),
  );
  await page.route("**/rest/v1/pulls**", (r) =>
    r.fulfill(json(r.request().url().includes("status=eq.running") ? null : pulls)),
  );
  const postsByPull: Record<string, unknown[]> = {
    // Hims leads now; previously Hers led → "Hims moved up to #1". New posts carry a new prefix.
    [LATEST.id]: makePosts(LATEST.id, new Date(LATEST.started_at), {
      boost: { "c-hims": 1.6, ...opts.boost },
      withThumbs: true,
      extraTag: "menopause", // only in the latest pull → "new tag #menopause"
      counts: opts.counts,
    }).concat(
      opts.linkedIn ? (makeLinkedInPosts(LATEST.id, new Date(LATEST.started_at)) as never[]) : [],
      opts.facebook ? (makeFacebookPosts(LATEST.id, new Date(LATEST.started_at)) as never[]) : [],
    ),
    [PREVIOUS.id]: makePosts(PREVIOUS.id, new Date(PREVIOUS.started_at), {
      prefix: "old-",
      boost: { "c-hers": 1.4 },
    }).map((p, i) => (i % 3 === 0 ? { ...p, external_id: p.external_id.replace("old-", "") } : p)),
  };
  // Followers saved by each pull (26 Nov): counts, growth since the previous pull, engagement rate.
  await page.route("**/rest/v1/pull_tasks**", (r) =>
    new URL(r.request().url()).searchParams.get("select")?.includes("followers")
      ? r.fulfill(json(FOLLOWER_TASKS))
      : r.fallback(),
  );
  await page.route("**/rest/v1/posts**", (r) => {
    const pullId = new URL(r.request().url()).searchParams.get("pull_id")?.replace("eq.", "") ?? "";
    return r.fulfill(json(postsByPull[pullId] ?? []));
  });
  // Thumbnails: POST …/object/sign/post-thumbs creates signed URLs; GET on a signed URL returns the image.
  await page.route("**/storage/v1/object/sign/post-thumbs**", async (r) => {
    if (r.request().method() === "POST") {
      const { paths } = r.request().postDataJSON() as { paths: string[] };
      return r.fulfill(
        json(
          paths.map((path) => ({
            path,
            signedURL: `/object/sign/post-thumbs/${path}?token=test`,
            error: null,
          })),
        ),
      );
    }
    return r.fulfill({
      status: 200,
      contentType: "image/png",
      body: solidPng(48, 60, [196, 186, 172]),
    });
  });
}

async function ready(page: Page, path = "/overview") {
  await page.goto(appUrl(path));
  await page.locator("h1").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}

test("03 first run (no real pull yet)", async ({ page }, info) => {
  await setup(page, []);
  await ready(page);
  await expect(page.getByRole("heading", { level: 1, name: "Run your first pull" })).toBeVisible();
  await expect(
    page.getByText("6 brands: Found, Hers, Hims, LifeMD, Ro, WeightWatchers"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Pull data now" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Review competitors" })).toBeVisible();
  await noSidewaysScroll(page);
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await expect(page).toHaveScreenshot("first-run.png", { fullPage: true });
});

test("04 overview + 05e what's new", async ({ page }, info) => {
  await setup(page, [LATEST, PREVIOUS]);
  await ready(page);

  await expect(page.getByText("Last pulled 16 Nov, 16:20").filter({ visible: true })).toBeVisible();
  const bar = page.getByRole("region", { name: "What's new since the last pull" });
  await expect(bar).toContainText("New since 6 Nov");
  await expect(bar).toContainText("Hims moved up to #1");
  await expect(bar).toContainText("new tag #menopause");
  // KPI label: "Posts tracked" (tablet/desktop) or "Posts" (mobile, M02).
  await expect(
    page
      .getByText(/^Posts( tracked)?$/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  // NEW chip on a top post (desktop list or mobile cards — whichever is visible).
  await expect(
    page.getByText("New", { exact: true }).filter({ visible: true }).first(),
  ).toBeVisible();
  await expect(page.getByText(/SELECTION:/i)).toHaveCount(0);

  await noSidewaysScroll(page);
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await expect(page).toHaveScreenshot("overview.png", { fullPage: true });
});

test("Overview counts LinkedIn too (Slice 15b)", async ({ page }, info) => {
  await setup(page, [LATEST], { linkedIn: true });
  await ready(page);
  // 33 Instagram/TikTok + 27 LinkedIn posts in the fixture; all within 30 days of the pull.
  const both = makePosts(LATEST.id, new Date(LATEST.started_at)).length;
  const li = makeLinkedInPosts(LATEST.id, new Date(LATEST.started_at)).length;
  await expect(
    page.getByText(String(both + li), { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  if (info.project.name !== "mobile-390")
    await expect(page.getByText("Across 6 brands, all platforms")).toBeVisible();
  if (info.project.name !== "mobile-390")
    await expect(page.getByRole("radio", { name: "LinkedIn" })).toBeVisible();
  await noSidewaysScroll(page);
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await expect(page).toHaveScreenshot("overview-with-linkedin.png", { fullPage: true });
});

test("LinkedIn post without a thumbnail: Blue block, tag on a white chip (Slice 15c)", async ({
  page,
}, info) => {
  // Only LinkedIn posts, none with a thumbnail → Top posts shows the Blue fallback blocks.
  await setup(page, [LATEST], {
    counts: Object.fromEntries(BRANDS.map((b) => [b.id, 0])),
    linkedIn: true,
  });
  await ready(page);
  const card = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Top posts", exact: true }) });
  const block = card.locator("article .bg-blue").filter({ visible: true }).first();
  await expect(block).toHaveCSS("background-color", "rgb(52, 87, 186)"); // --color-blue
  const tag = block.locator("span").last();
  await expect(tag).toHaveCSS("background-color", "rgb(255, 255, 255)"); // white chip
  await noSidewaysScroll(page);
  await card.scrollIntoViewIfNeeded();
  await expect(card).toHaveScreenshot(`linkedin-no-thumbnail-${info.project.name}.png`);
});

test("Facebook on Overview (Slice 16b): Fresh block with a white tag chip, link to the page", async ({
  page,
}, info) => {
  // Only Facebook posts, none with a thumbnail → Top posts shows the Fresh fallback blocks.
  await setup(page, [LATEST], {
    counts: Object.fromEntries(BRANDS.map((b) => [b.id, 0])),
    facebook: true,
  });
  await ready(page);
  const card = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Top posts", exact: true }) });
  const block = card.locator("article .bg-fresh").filter({ visible: true }).first();
  await expect(block).toHaveCSS("background-color", "rgb(12, 82, 56)"); // --color-fresh
  const tag = block.locator("span").last();
  await expect(tag).toHaveCSS("background-color", "rgb(255, 255, 255)"); // white chip
  await expect(
    card
      .getByText(/\sreactions · /)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  // Slice 16c: Facebook posts can be saved as ideas.
  await expect(
    card.getByRole("button", { name: "Save as idea" }).filter({ visible: true }).first(),
  ).toBeVisible();
  if (info.project.name !== "mobile-390") {
    await card.getByRole("button", { name: "See all" }).click(); // 18 fix: platform menu
  }
  await expect(
    card.getByRole("link", { name: "All Facebook posts" }).filter({ visible: true }),
  ).toHaveCount(1);
  if (info.project.name !== "mobile-390") {
    await page.keyboard.press("Escape");
    await card.getByRole("button", { name: "See all" }).blur(); // no focus ring in the shot
  }
  await noSidewaysScroll(page);
  await card.scrollIntoViewIfNeeded();
  await expect(card).toHaveScreenshot(`facebook-no-thumbnail-${info.project.name}.png`);
});

test("stale data (> 7 days) is amber", async ({ page }) => {
  await setup(page, [{ ...LATEST, id: "pull-new", started_at: "2026-11-07T09:00:00Z" }]);
  await ready(page);
  const stale = page.getByText("Last pulled 7 Nov · 10 days ago").filter({ visible: true });
  await expect(stale).toBeVisible();
  await expect(stale).toHaveCSS("color", "rgb(178, 107, 0)"); // --color-amber-text
  await expect(page.getByRole("region", { name: "What's new since the last pull" })).toHaveCount(0);
  await expect(page).toHaveScreenshot("overview-stale.png");
});

test("compare mode (2 brands) and one brand", async ({ page }, info) => {
  await setup(page, [LATEST]);
  await ready(page);
  const pills = page.getByRole("group", { name: "Brands" });
  await pills.getByRole("button", { name: "Hims", exact: true }).click();
  await expect(page.getByText("Posting rate", { exact: true })).toBeVisible();

  await pills.getByRole("button", { name: "Ro", exact: true }).click();
  await expect(page.getByText("Most active", { exact: true })).toBeVisible();
  if (info.project.name !== "mobile-390") {
    // Captions are hidden on mobile (M02).
    await expect(page.getByText("Across 2 brands, all platforms")).toBeVisible();
  }
  await expect(page).toHaveScreenshot("overview-compare.png", { fullPage: true });
});

test("date range: 7 and 30 days; 90 only after a 90-day pull, else ?days=90 falls back to 30", async ({
  page,
}, info) => {
  const phone = info.project.name === "mobile-390";
  await setup(page, [LATEST]);
  await ready(page, "/overview?days=90");
  // A 30-day pull: no 90-day option, and ?days=90 shows 30 days (dropped from the URL).
  await expect(page).not.toHaveURL(/days=/);
  if (phone) {
    const select = page.getByRole("combobox", { name: "Date range" }); // the mobile select
    await expect(select).toHaveValue("30");
    await expect(select.locator('option[value="90"]')).toHaveCount(0);
    await select.selectOption("7");
  } else {
    await expect(page.getByRole("radio", { name: "30 days" })).toBeChecked();
    await expect(page.getByRole("radio", { name: "90 days" })).toHaveCount(0);
    await page.getByRole("radio", { name: "7 days" }).click();
  }
  await expect(page).toHaveURL(/days=7/);
});

test("a 90-day pull adds the 90 days option, kept in the URL", async ({ page }, info) => {
  const phone = info.project.name === "mobile-390";
  await setup(page, [{ ...LATEST, window_days: 90 } as typeof LATEST]);
  await ready(page);
  if (phone) {
    const select = page.getByRole("combobox", { name: "Date range" });
    await select.selectOption("90");
  } else {
    await page.getByRole("radio", { name: "90 days" }).click();
    await expect(page.getByRole("radio", { name: "90 days" })).toBeChecked();
  }
  await expect(page).toHaveURL(/days=90/);
  // A reload keeps it.
  await page.reload();
  await page.locator("h1").first().waitFor();
  await expect(page).toHaveURL(/days=90/);
  if (!phone) await expect(page.getByRole("radio", { name: "90 days" })).toBeChecked();
  await noSidewaysScroll(page);
});

test("platform switch navigates and keeps brands + date range", async ({ page }, info) => {
  const mobile = info.project.name === "mobile-390";
  await setup(page, [LATEST]);
  await ready(page, "/overview?days=7");
  await page.getByRole("group", { name: "Brands" }).getByRole("button", { name: "Hims" }).click();
  // Phones: "Platform" chip → bottom sheet (Slice 16b); tablet/desktop: All / IG / TikTok / LinkedIn.
  await pickPlatform(page, "TikTok", mobile);
  await expect(page).toHaveURL(/\/tiktok\?days=7$/);
  await expect(currentPlatform(page, "TikTok", mobile)).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Brands" }).getByRole("button", { name: "Hims" }),
  ).toHaveAttribute("aria-pressed", "true");
  if (mobile) {
    await pickPlatform(page, "Instagram", mobile);
    await expect(page).toHaveURL(/\/instagram\?days=7$/);
  } else {
    await page.getByRole("radio", { name: "All" }).click();
    await expect(page).toHaveURL(/\/overview\?days=7$/);
    await expect(page.getByRole("radio", { name: "All", checked: true })).toBeVisible();
  }
});

test("Top posts links open the platform page with all posts expanded", async ({ page }, info) => {
  const mobile = info.project.name === "mobile-390";
  await setup(page, [LATEST]);
  await ready(page, "/overview?days=7");
  const card = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Top posts", exact: true }) });
  // 3 Dec: 6 on desktop, 3 on tablet and phones.
  await expect(card.getByRole("article").filter({ visible: true })).toHaveCount(
    info.project.name === "desktop-1440" ? 6 : 3,
  );
  await page.getByRole("group", { name: "Brands" }).getByRole("button", { name: "Hims" }).click();
  await expect(card.getByRole("button", { name: "Show less" })).toHaveCount(0);
  if (!mobile) {
    // Tablet/desktop: one "See all ▾" opens a menu of the client's platforms (5 links overflowed).
    const seeAll = card.getByRole("button", { name: "See all" });
    await expect(seeAll).toHaveAttribute("aria-expanded", "false");
    await expect(card.getByRole("link", { name: "All Instagram posts" })).toHaveCount(0);
    await seeAll.click();
    await expect(seeAll).toHaveAttribute("aria-expanded", "true");
    const menu = card.getByRole("list", { name: "See all posts on" });
    await expect(menu.getByRole("link")).toHaveCount(3);
    // Inside the card's right edge and the viewport.
    const [m, c] = [await menu.boundingBox(), await card.boundingBox()];
    expect(m!.x + m!.width).toBeLessThanOrEqual(c!.x + c!.width + 1);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(seeAll).toBeFocused();
    await seeAll.click();
  } else {
    await expect(
      card.getByRole("button", { name: "See all" }).filter({ visible: true }),
    ).toHaveCount(0);
  }
  const ig = card.getByRole("link", { name: "All Instagram posts" }).filter({ visible: true });
  const tt = card.getByRole("link", { name: "All TikTok posts" }).filter({ visible: true });
  const li = card.getByRole("link", { name: "All LinkedIn posts" }).filter({ visible: true });
  await expect(ig).toHaveCount(1);
  await expect(tt).toHaveCount(1);
  await expect(li).toHaveCount(1);
  if (mobile) {
    // Stacked under the sideways cards.
    const cards = await card.locator("article").filter({ visible: true }).last().boundingBox();
    const [a, b] = [await ig.boundingBox(), await tt.boundingBox()];
    expect(a!.y).toBeGreaterThan(cards!.y + cards!.height - 1);
    expect(b!.y).toBeGreaterThan(a!.y);
    expect((await li.boundingBox())!.y).toBeGreaterThan(b!.y);
    await tapTargetsOk(page);
  }
  await noSidewaysScroll(page);

  await ig.click(); // Hims has Instagram posts in the last 7 days of this fixture
  await expect(page).toHaveURL(/\/instagram\?days=7&posts=all$/);
  const social = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Top posts on Instagram" }) });
  const showLess = social.getByRole("button", { name: "Show less" }).first();
  await expect(showLess).toHaveAttribute("aria-expanded", "true");
  await expect(showLess).toBeInViewport();
  // Not hidden under the sticky mobile app bar.
  expect((await showLess.boundingBox())!.y).toBeGreaterThan(mobile ? 64 : 0);
  await expect(
    page.getByRole("group", { name: "Brands" }).getByRole("button", { name: "Hims" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveScreenshot("overview-to-instagram-all.png");
});

test("dismissing what's new hides it until the next pull", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  await setup(page, [LATEST, PREVIOUS]);
  await ready(page);
  const bar = page.getByRole("region", { name: "What's new since the last pull" });
  await bar.getByRole("button", { name: "Hide until the next pull" }).click();
  await expect(bar).toHaveCount(0);
  await page.reload();
  await page.locator("h1").first().waitFor();
  await expect(page.getByText("Leaderboard")).toBeVisible();
  await expect(bar).toHaveCount(0);
});

test("Save as idea — 06d / M10 dialog, post attached, thumbnail copied", async ({ page }, info) => {
  await setup(page, [LATEST]);
  // Every post gets a thumbnail here (the fixtures give one only to each brand's first two).
  const posts = makePosts(LATEST.id, new Date(LATEST.started_at), { withThumbs: true }).map(
    (p, i) => ({ ...p, thumbnail_path: `client-1/${LATEST.id}/thumb-${i}.jpg` }),
  );
  await page.route("**/rest/v1/posts**", (r) => r.fulfill(json(posts)));
  const inserts: Record<string, unknown>[] = [];
  const uploads: { path: string; bytes: number; type: string }[] = [];
  await page.route("**/rest/v1/ideas**", (r) => {
    if (r.request().method() !== "POST") return r.fulfill(json([]));
    inserts.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill({ status: 201, body: "" });
  });
  await page.route("**/storage/v1/object/idea-images/**", (r) => {
    const body = r.request().postDataBuffer() ?? Buffer.alloc(0);
    uploads.push({
      path: decodeURIComponent(new URL(r.request().url()).pathname.split("/idea-images/")[1]),
      bytes: body.length,
      type: body.includes("image/webp") ? "webp" : body.includes("image/jpeg") ? "jpeg" : "?",
    });
    return r.fulfill(json({ Key: "x", Id: "x" }));
  });
  await ready(page);

  // A post with a thumbnail.
  const post = page
    .locator("article")
    .filter({ has: page.locator("img") })
    .filter({ visible: true })
    .first();
  const caption = (await post.locator("p.line-clamp-2").innerText()).trim();
  await post.getByRole("button", { name: "Save as idea" }).click();
  const dialog = page.getByRole("dialog", { name: "Save to idea board" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(caption)).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Your idea" })).toBeFocused();
  await expect(
    dialog.getByText("Instagram", { exact: true }).or(dialog.getByText("TikTok", { exact: true })),
  ).toBeVisible();
  await dialog.getByRole("textbox", { name: "Your idea" }).fill("OBU version for month one");
  await dialog.getByRole("button", { name: "+ tag" }).click();
  await dialog.getByRole("textbox", { name: "New tag" }).fill("Hook");
  await dialog.getByRole("textbox", { name: "New tag" }).press("Enter");
  await page.waitForTimeout(300); // sheet slide-in on phones
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`save-as-idea-${info.project.name}.png`);

  await dialog.getByRole("button", { name: "Save idea" }).click();
  await expect(page.getByText("Saved to idea board")).toBeVisible();
  await expect(dialog).toBeHidden();

  const row = inserts[0];
  expect(row).toMatchObject({
    client_id: "client-1",
    kind: "post",
    note: "OBU version for month one",
    tags: ["Hook"],
    source_snapshot: expect.objectContaining({ caption, saved_from: "overview" }),
  });
  expect(row.source_post_id).toEqual(expect.any(String));
  expect(["instagram", "tiktok"]).toContain(row.platform);
  // The thumbnail is copied (compressed) into idea-images and kept with the idea.
  expect(uploads).toHaveLength(1);
  expect(uploads[0].path).toBe(`client-1/${String(row.id)}.webp`);
  expect(uploads[0].type).toBe("webp");
  expect(row).toMatchObject({ image_path: uploads[0].path, image_width: 48, image_height: 60 });

  // "Open" goes to the new idea on the board.
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/ideas\\?idea=${String(row.id)}$`));
});

test("Open post opens the original", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  await setup(page, [LATEST]);
  await ready(page);
  const open = page.getByRole("link", { name: /Open post/ }).first();
  await expect(open).toHaveAttribute("target", "_blank");
  await expect(open).toHaveAttribute("href", /^https:\/\/example\.com\//);
});

test("leaderboard row selects that brand's pill", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  await setup(page, [LATEST]);
  await ready(page);
  await page.getByRole("table").getByRole("button", { name: /Ro$/ }).click();
  await expect(
    page.getByRole("group", { name: "Brands" }).getByRole("button", { name: "Ro", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("KPI tiles: values never cut off, all the same height", async ({ page }, info) => {
  // WeightWatchers is most active → the longest value lands in a tile.
  await setup(page, [LATEST], { counts: { "c-ww": 14 } });
  await ready(page);
  await expect(
    page.getByText("WeightWatchers", { exact: true }).filter({ visible: true }).first(),
  ).toBeVisible();

  const tiles = page.locator(".\\@container");
  await expect(tiles).toHaveCount(4);
  const report = await tiles.evaluateAll((els) =>
    els.map((el) => {
      const value = el.querySelector<HTMLElement>("[title]")!;
      return {
        text: value.textContent,
        cutOff: value.scrollWidth > value.clientWidth + 1,
        height: Math.round(el.getBoundingClientRect().height),
      };
    }),
  );
  expect(
    report.filter((r) => r.cutOff),
    "KPI values cut off",
  ).toEqual([]);
  expect(report.map((r) => r.text)).toContain("WeightWatchers");
  expect(new Set(report.map((r) => r.height)).size, `heights ${report.map((r) => r.height)}`).toBe(
    1,
  );
  // Best time: weekday + day part, like the platform pages and Blip (polish #22); hours in the caption.
  expect(report[3].text).toMatch(/^[A-Z][a-z]{2} (morning|midday|afternoon|evening|night)$/);
  await expect(page).toHaveScreenshot(`kpis-long-values.png`, { fullPage: false });
  void info;
});

test("carried platforms (18b): the Last pulled line, What's new and the platform page say so", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  // The latest pull didn't fetch TikTok: it was copied from the 6 Nov pull.
  const carried = { ...LATEST, carried: { tiktok: "2026-11-06T10:00:00Z" } };
  await setup(page, [carried, PREVIOUS]);
  await ready(page);
  const line = page.getByText(/^Last pulled 16 Nov, 16:20 · TikTok from 6 Nov/).filter({
    visible: true,
  });
  await expect(line).toBeVisible();
  // The oldest data shown (6 Nov, 11 days) is more than a week old: amber.
  await expect(line).toHaveCSS("color", "rgb(178, 107, 0)");
  await expect(
    page
      .getByRole("region", { name: "What's new since the last pull" })
      .getByText("TikTok wasn’t pulled this time, so it isn’t compared."),
  ).toBeVisible();

  // 3 Dec: the platform pages sit in the Platforms group, closed on Overview.
  await page.getByRole("button", { name: "Platforms" }).filter({ visible: true }).click();
  await page.getByRole("link", { name: "TikTok", exact: true }).first().click();
  await expect(
    page.getByText("From the 6 Nov pull · 11 days ago").filter({ visible: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Instagram", exact: true }).first().click();
  await expect(
    page.getByText(/^Last pulled 16 Nov, 16:20$/).filter({ visible: true }),
  ).toBeVisible();
});

test("pointer cursor on clickables, not-allowed when disabled (polish 2)", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop-1440", "a mouse check, once");
  await setup(page, [LATEST, PREVIOUS]);
  await ready(page);
  const cursor = (l: import("@playwright/test").Locator) =>
    l.evaluate((el) => getComputedStyle(el).cursor);
  const pointer = [
    page.getByRole("button", { name: "Refresh" }).filter({ visible: true }).first(), // button
    page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Calendar" }), // link
    page.getByRole("group", { name: "Brands" }).getByRole("button", { name: "Hims" }), // pill
    page.getByRole("radio", { name: "Instagram" }).first(), // platform segment
    page.getByRole("radio", { name: "7 days" }), // range segment
    page.getByRole("button", { name: /^Client: OBU Health/ }).first(), // the client card
    page.getByRole("button", { name: "See all" }), // a text link button
    page.getByRole("button", { name: "Ask Blip what changed" }),
  ];
  // poll: a button can re-render while the page settles (a detached node has no computed style).
  for (const l of pointer) await expect.poll(() => cursor(l)).toBe("pointer");

  // Checkboxes (the shared one in Refresh): the input and its row.
  await page.route("**/functions/v1/pull-start**", (r) =>
    r.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "preview",
        estimate: {
          perPlatform: { instagram: { tasks: 6, expected: 36, max: 48 } },
          expected: 36,
          max: 48,
        },
        credits: { remaining: 500, plan: 1000, periodStart: null, resetsAt: null },
        lastPullAt: LATEST.started_at,
        brands: 6,
        pageCap: 4,
        windowDays: 30,
        isTest: false,
      }),
    }),
  );
  await page.getByRole("button", { name: "Refresh" }).filter({ visible: true }).first().click();
  const box = page.getByRole("dialog").getByRole("checkbox", { name: /Instagram/ });
  await expect.poll(() => cursor(box)).toBe("pointer");
});

test("leaderboard: followers, growth since the last pull, engagement rate and its sort (26 Nov)", async ({
  page,
}, info) => {
  await setup(page, [LATEST, PREVIOUS]);
  await ready(page);
  const card = page
    .getByRole("heading", { name: "Leaderboard" })
    .locator("xpath=ancestor::section[1]");
  // All (audit 1 Dec, #9): followers per platform, never summed (no 532K), and "Vs. average".
  if (info.project.name === "mobile-390") {
    const hims = card.getByRole("button").filter({ hasText: "Hims" }).filter({ visible: true });
    await expect(hims).toContainText("412K");
    await expect(hims).toContainText("120K");
    await expect(hims).not.toContainText("532K");
  } else {
    const hims = page.getByRole("row").filter({ hasText: "Hims" });
    await expect(hims).toContainText("412K"); // Instagram
    await expect(hims).toContainText("120K"); // TikTok
    await expect(hims).not.toContainText("532K");
    await expect(hims).toContainText("×"); // Vs. average
    await expect(card.getByRole("columnheader", { name: "Vs. average" })).toBeVisible();
  }
  // Sort by engagement rate: small accounts with strong posts move up.
  await page.getByRole("radio", { name: "Engagement rate" }).click();
  await expect(page.getByRole("radio", { name: "Engagement rate" })).toBeChecked();
  await expect(page.getByRole("button", { name: "What is engagement rate?" })).toBeVisible();
  await noSidewaysScroll(page);
  if (info.project.name === "mobile-390") await tapTargetsOk(page);
  await expect(card).toHaveScreenshot(`leaderboard-rate-${info.project.name}.png`);
});
