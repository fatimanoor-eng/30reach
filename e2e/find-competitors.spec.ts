import { expect, test, type Page, type Route } from "@playwright/test";
import { appUrl, noSidewaysScroll, signInAs, stubSupabase, tapTargetsOk } from "./helpers";

/*
 * Competitors › Find competitors (4 Dec 2026): Add client's discovery run again for a client that exists.
 * scan-site / suggest-competitors are mocked with made-up brands: no credits are spent here.
 */
test.use({ timezoneId: "UTC" });

const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

const SCAN = {
  status: "ok",
  credits: 1,
  website: "https://www.obuhealth.com",
  name: "OBU Health",
  description: "Weight loss treatments online with board-certified doctors.",
  country: "US",
  language: "en",
  industry: "Telehealth",
  audience: "Adults",
  regulated: [],
  audienceIsKids: false,
  healthMonths: true,
  rules: [],
  queries: ["online weight loss doctors", "telehealth weight loss brands"],
  scope: "national",
  color: null,
  logoPath: null,
  logoUrl: null,
  accounts: [{ platform: "instagram", handle: "obuhealth", url: null }],
};

/** Made-up brands. "Leafwell" is tracked by name, "Peak Clinic" links a tracked handle. */
const SUGGESTIONS = [
  ["Brightpath Health", "brightpathhealth.example", "online weight care"],
  ["Leafwell", "leafwell.example", "telehealth"],
  ["Peak Clinic", "peakclinic.example", "weight clinic"],
  ["Northside Care", "northsidecare.example", "virtual clinic"],
].map(([name, domain, about]) => ({
  name,
  website: `https://${domain}`,
  domain,
  about,
  why: "",
  sameModel: true,
}));
const BIG = [
  {
    name: "Mega Wellness",
    website: "https://megawellness.example",
    domain: "megawellness.example",
    about: "Wellness",
    why: "Big on social",
    followers: { platform: "instagram", handle: "megawellness", count: 512_000 },
  },
];
const ACCOUNTS: Record<string, { platform: string; handle: string | null; url: string | null }[]> =
  {
    "https://brightpathhealth.example": [
      { platform: "instagram", handle: "brightpathhealth", url: null },
      { platform: "tiktok", handle: "brightpath", url: null },
    ],
    "https://peakclinic.example": [{ platform: "instagram", handle: "peak.clinic", url: null }],
    "https://northsidecare.example": [
      { platform: "instagram", handle: "northsidecare", url: null },
    ],
  };

const TRACKED = [
  {
    id: "c-leaf",
    name: "Leafwell",
    initials: "Le",
    instagram_handle: "leafwell",
    tiktok_handle: null,
    linkedin_url: null,
    facebook_url: null,
    x_handle: null,
    youtube_handle: null,
    instagram_status: "ok",
    tiktok_status: "unchecked",
    linkedin_status: "unchecked",
    facebook_status: "unchecked",
    x_status: "unchecked",
    youtube_status: "unchecked",
  },
  {
    id: "c-peak",
    name: "Summit Weight Co",
    initials: "SW",
    instagram_handle: "peak.clinic",
    tiktok_handle: null,
    linkedin_url: null,
    facebook_url: null,
    x_handle: null,
    youtube_handle: null,
    instagram_status: "ok",
    tiktok_status: "unchecked",
    linkedin_status: "unchecked",
    facebook_status: "unchecked",
    x_status: "unchecked",
    youtube_status: "unchecked",
  },
];

type Calls = { scans: unknown[]; suggest: Record<string, unknown>[]; inserts: unknown[] };

async function setup(
  page: Page,
  {
    tracked = TRACKED,
    suggest = "ok" as "ok" | "none" | "rate_limited",
    hold = false,
  }: { tracked?: unknown[]; suggest?: "ok" | "none" | "rate_limited"; hold?: boolean } = {},
) {
  const calls: Calls = { scans: [], suggest: [], inserts: [] };
  let release!: () => void;
  const gate = hold ? new Promise<void>((r) => (release = r)) : Promise.resolve();
  await page.clock.setFixedTime(new Date("2026-12-04T12:00:00Z"));
  await stubSupabase(page);
  await signInAs(page);
  await page.route("**/rest/v1/competitors**", async (r: Route) => {
    if (r.request().method() === "POST") {
      calls.inserts.push(r.request().postDataJSON());
      return r.fulfill({ status: 201, body: "" });
    }
    return r.fulfill(json(tracked));
  });
  await page.route("**/rest/v1/pulls**", (r) =>
    r.fulfill(json(r.request().url().includes("status=eq.running") ? null : [])),
  );
  await page.route("**/rest/v1/posts**", (r) => r.fulfill(json([])));
  await page.route("**/rest/v1/rpc/claim_scan_usage", (r) => r.fulfill(json(3)));
  await page.route("**/functions/v1/scan-site", async (r: Route) => {
    const body = r.request().postDataJSON() as { url: string; mode: string };
    calls.scans.push(body);
    if (body.mode === "client") return r.fulfill(json(SCAN));
    await r.fulfill(json({ status: "ok", credits: 1, accounts: ACCOUNTS[body.url] ?? [] }));
  });
  await page.route("**/functions/v1/suggest-competitors", async (r: Route) => {
    calls.suggest.push(r.request().postDataJSON());
    await gate;
    if (suggest === "rate_limited")
      return r.fulfill(json({ error: "rate_limited", retryAfter: 20 }, 429));
    await r.fulfill(
      json(
        suggest === "none"
          ? {
              suggestions: SUGGESTIONS.slice(1, 3),
              big: [],
              credits: 6,
              searched: [],
              unresolved: [],
            }
          : { suggestions: SUGGESTIONS, big: BIG, credits: 8, searched: [], unresolved: [] },
      ),
    );
  });
  return { calls, release: () => release?.() };
}

async function open(page: Page, path: string) {
  await page.goto(appUrl(path));
  await page.locator("h1").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}

const isMobile = (name: string) => name === "mobile-390";

test("no competitors: the finder is the page itself, Find competitors its main action", async ({
  page,
}, info) => {
  const { calls } = await setup(page, { tracked: [] });
  await open(page, "/competitors");
  const empty = page.getByText("Find the competitors to follow");
  await expect(empty).toBeVisible();
  // Fix 8 Dec: in the page, not a drawer: the names field and the cost are right there.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Know any competitors already? (optional)")).toBeVisible();
  await expect(page.getByText(/About 15–18 Firecrawl credits · 588 left/)).toBeVisible();
  const find = page.getByRole("button", { name: "Find competitors" });
  await expect(find).toHaveCount(1); // the page's, not the header's
  await expect(find).toHaveClass(/bg-ink/);
  await expect(page.getByRole("button", { name: "Add by hand" })).toBeVisible();
  await noSidewaysScroll(page);
  if (isMobile(info.project.name)) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`find-empty-${info.project.name}.png`, { fullPage: true });
  expect(calls.scans).toEqual([]);
});

test("with competitors: a secondary action in the header", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  await setup(page);
  await open(page, "/competitors");
  const find = page.getByRole("button", { name: "Find competitors" });
  await expect(find).toBeVisible();
  await expect(find).not.toHaveClass(/bg-ink/);
  await find.click();
  await expect(page).toHaveURL(/\/competitors\?find=1$/);
  await expect(page.getByRole("dialog", { name: "Find competitors" })).toBeVisible();
});

test("the cost shows first; nothing is called until Find competitors", async ({ page }, info) => {
  const { calls } = await setup(page);
  await open(page, "/competitors?find=1");
  const dialog = page.getByRole("dialog", { name: "Find competitors" });
  await expect(dialog.getByText(/About 15–18 Firecrawl credits · 588 left/)).toBeVisible();
  await expect(dialog.getByLabel("Know any competitors already? (optional)")).toBeVisible();
  await noSidewaysScroll(page);
  if (isMobile(info.project.name)) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`find-start-${info.project.name}.png`);
  expect(calls.scans).toEqual([]);
  expect(calls.suggest).toEqual([]);
});

test("runs discovery with the known names, hides tracked brands, adds only the ticked ones", async ({
  page,
}, info) => {
  const { calls } = await setup(page);
  await open(page, "/competitors?find=1");
  const dialog = page.getByRole("dialog", { name: "Find competitors" });
  await dialog
    .getByLabel("Know any competitors already? (optional)")
    .fill("Brightpath Health, northsidecare.example");
  await dialog.getByRole("button", { name: "Find competitors" }).click();

  await expect(dialog.getByText(/Tick the ones to track/)).toBeVisible();
  // Same discovery as Add client: the site, then suggest-competitors with the scan and the known names.
  expect(calls.scans[0]).toMatchObject({ url: "https://www.obuhealth.com", mode: "client" });
  expect(calls.suggest).toHaveLength(1);
  expect(calls.suggest[0]).toMatchObject({
    name: "OBU Health",
    queries: SCAN.queries,
    scope: "national",
    known: "Brightpath Health, northsidecare.example",
  });
  // Already tracked: Leafwell (by name) and Peak Clinic (its Instagram is tracked) aren't offered,
  // and their sites aren't read.
  await expect(dialog.getByText("Leafwell")).toHaveCount(0);
  await expect(dialog.getByText("Peak Clinic")).toHaveCount(0);
  expect(calls.scans.map((s) => (s as { url: string }).url)).not.toContain(
    "https://leafwell.example",
  );
  await expect(dialog.getByRole("checkbox", { name: "Track Brightpath Health" })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "Track Northside Care" })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "Track Mega Wellness" })).not.toBeChecked();
  await expect(dialog.getByText("Big in your space")).toBeVisible();

  await page.evaluate(() => document.fonts.ready);
  await noSidewaysScroll(page);
  if (isMobile(info.project.name)) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`find-review-${info.project.name}.png`);
  if (info.project.name !== "desktop-1440") return;

  // Untick one: only the ticked one is added, with the accounts its site links.
  await dialog.getByRole("checkbox", { name: "Track Northside Care" }).uncheck({ force: true });
  await dialog.getByRole("button", { name: "Add 1 competitor" }).click();
  await expect(page.getByRole("status").getByText("Added 1 competitor")).toBeVisible();
  expect(calls.inserts).toHaveLength(1);
  const rows = calls.inserts[0] as Record<string, unknown>[];
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    client_id: "client-1",
    name: "Brightpath Health",
    instagram_handle: "brightpathhealth",
    tiktok_handle: "brightpath",
  });
  await expect(dialog).toBeHidden();
});

test("nothing new: says so calmly, with Try again and Add one by hand", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  await setup(page, { suggest: "none" });
  await open(page, "/competitors?find=1");
  const dialog = page.getByRole("dialog", { name: "Find competitors" });
  await dialog.getByRole("button", { name: "Find competitors" }).click();
  await expect(dialog.getByText("No new competitors found")).toBeVisible();
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(dialog.getByText(/About 15–18 Firecrawl credits/)).toBeVisible();
  await open(page, "/competitors?find=1");
  await dialog.getByRole("button", { name: "Find competitors" }).click();
  await dialog.getByRole("button", { name: "Add one by hand" }).click();
  await expect(page).toHaveURL(/\/competitors\?add=1$/);
  await expect(page.getByRole("dialog", { name: "Add competitor" })).toBeVisible();
});

test("rate limited: Try again waits", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  await setup(page, { suggest: "rate_limited" });
  await open(page, "/competitors?find=1");
  const dialog = page.getByRole("dialog", { name: "Find competitors" });
  await dialog.getByRole("button", { name: "Find competitors" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Firecrawl is busy right now");
  await expect(dialog.getByRole("button", { name: /Try again in/ })).toBeDisabled();
});

test("loading: the step it's on and the credits used so far", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  const { release } = await setup(page, { hold: true });
  await open(page, "/competitors?find=1");
  const dialog = page.getByRole("dialog", { name: "Find competitors" });
  await dialog.getByRole("button", { name: "Find competitors" }).click();
  await expect(dialog.getByText("Step 2 of 3 · Finding competitors")).toBeVisible();
  await expect(dialog.getByText("1 credit used so far")).toBeVisible();
  release();
  await expect(dialog.getByText(/Tick the ones to track/)).toBeVisible();
});

test("Overview with no competitors points to Find competitors", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  await setup(page, { tracked: [] });
  await open(page, "/overview");
  const link = page.getByRole("link", { name: "Find competitors" });
  await expect(link).toHaveAttribute("href", "/c/obu-health/competitors?find=1");
  await link.click();
  // No competitors: the finder is the page itself (fix 8 Dec), no drawer.
  await expect(page.getByText("Find the competitors to follow")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

// ───────────────────────────── fixes 8 Dec (a live test)

test("no competitors: search, progress and results stay in the page", async ({ page }, info) => {
  const { calls, release } = await setup(page, { tracked: [], hold: true });
  await open(page, "/competitors");
  await page.getByLabel("Know any competitors already? (optional)").fill("hims, hers, promescent");
  await page.getByRole("button", { name: "Find competitors" }).click();
  await expect(page.getByText("Step 2 of 3 · Finding competitors")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(calls.suggest[0]).toMatchObject({ known: "hims, hers, promescent" });
  release();
  await expect(page.getByText(/Tick the ones to track/)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Track Brightpath Health" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Track Mega Wellness" })).not.toBeChecked();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  await noSidewaysScroll(page);
  if (isMobile(info.project.name)) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`find-inline-review-${info.project.name}.png`, {
    fullPage: true,
  });
});

test("closing the drawer loses nothing: the run carries on, and its results wait", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  const { calls, release } = await setup(page, { hold: true });
  await open(page, "/competitors?find=1");
  const dialog = page.getByRole("dialog", { name: "Find competitors" });
  const names = dialog.getByLabel("Know any competitors already? (optional)");

  // Typed names stay when it's closed before running.
  await names.fill("hims, hers, promescent");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Find competitors" }).click();
  await expect(names).toHaveValue("hims, hers, promescent");

  // Closed while it runs: it carries on; the header button says so.
  await dialog.getByRole("button", { name: "Find competitors" }).click();
  await expect(dialog.getByText("Step 2 of 3 · Finding competitors")).toBeVisible();
  await expect(dialog.getByText(/You can close this: it carries on/)).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  const header = page.getByRole("button", { name: "Finding competitors…" });
  await expect(header).toBeVisible();
  release();
  // Brightpath, Northside and Mega Wellness (Leafwell and Peak Clinic are tracked already).
  const review = page.getByRole("button", { name: "Review 3 found" });
  await expect(review).toBeVisible();
  expect(calls.suggest).toHaveLength(1);

  // Reopened: the results, as they were (no second run, no credits).
  await review.click();
  await expect(dialog.getByText(/Tick the ones to track/)).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "Track Brightpath Health" })).toBeChecked();
  expect(calls.suggest).toHaveLength(1);
  await dialog.getByRole("checkbox", { name: "Track Northside Care" }).uncheck({ force: true });
  await dialog.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Review 3 found" }).click();
  await expect(dialog.getByRole("checkbox", { name: "Track Northside Care" })).not.toBeChecked();

  // Discard clears them: the header is back to Find competitors.
  await dialog.getByRole("button", { name: "Discard" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Find competitors" }).click();
  await expect(names).toHaveValue("");
});

test("Stop: the run stops and the finder starts again, names kept", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  const { release } = await setup(page, { hold: true });
  await open(page, "/competitors?find=1");
  const dialog = page.getByRole("dialog", { name: "Find competitors" });
  await dialog.getByLabel("Know any competitors already? (optional)").fill("hims");
  await dialog.getByRole("button", { name: "Find competitors" }).click();
  await expect(dialog.getByText("Step 2 of 3 · Finding competitors")).toBeVisible();
  await dialog.getByRole("button", { name: "Stop" }).click();
  await expect(dialog.getByLabel("Know any competitors already? (optional)")).toHaveValue("hims");
  release();
  // The stopped run's answer is ignored.
  await page.waitForTimeout(300);
  await expect(dialog.getByText(/Tick the ones to track/)).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Find competitors" })).toBeVisible();
});
