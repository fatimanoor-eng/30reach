import { expect, test, type Page } from "@playwright/test";
import { noSidewaysScroll, OBU, ready, signInAs, stubClients, stubSupabase } from "./helpers";

/*
 * Review v2, Round D (15 Dec 2026): the phone kits (Figma 8009:221 Instagram, 8012:210 Facebook, 8013:220 X,
 * 8014:245 LinkedIn, 8016:141 TikTok) on /review/kits: every screen, with OBU's name, bio and website from Client
 * settings and sample pictures. A screenshot per kit (desktop) to compare with the Figma frames; at every size the
 * page fits and has no link in the menus.
 */
// 106 characters: whole on Instagram, X and LinkedIn; cut on Facebook (101) and TikTok (80).
const BIO =
  "Our Best Us. Doctor-led weight care, online, with US board-certified doctors and a care team that answers.";

async function setup(page: Page) {
  await signInAs(page);
  await stubSupabase(page);
  await stubClients(page, [{ ...OBU, bio: BIO }]);
  await page.route("**/rest/v1/brand_assets**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );
}

test.describe("Review phone kits", () => {
  test.beforeEach(async ({ page }) => setup(page));

  test("every kit screen shows, with the bio and no made-up counts", async ({ page }) => {
    await ready(page, "/review/kits");
    await expect(page.getByRole("heading", { name: "Phone kits" })).toBeVisible();
    for (const [p, views] of [
      ["instagram", ["feed", "profile", "opened"]],
      ["facebook", ["feed", "profile", "opened"]],
      ["x", ["feed", "profile", "opened"]],
      ["linkedin", ["feed", "profile", "opened"]],
      ["tiktok", ["feed", "profile"]],
    ] as const)
      for (const v of views) await expect(page.getByTestId(`kit-${p}-${v}`)).toBeVisible();

    // Profiles: the bio from Client settings, cut per platform (TikTok 80), and "This post" outlined.
    const ig = page.getByTestId("kit-instagram-profile");
    await expect(ig.getByTestId("profile-bio")).toHaveText(BIO);
    await expect(page.getByTestId("kit-tiktok-profile").getByTestId("profile-bio")).toHaveText(
      `${BIO.slice(0, 79).trimEnd()}…`,
    );
    await expect(page.getByTestId("kit-facebook-profile").getByTestId("profile-bio")).toHaveText(
      `${BIO.slice(0, 100).trimEnd()}…`,
    );
    await expect(page.getByTestId("kit-x-profile").getByTestId("profile-bio")).toHaveText(BIO);
    for (const p of ["instagram", "facebook", "x", "linkedin", "tiktok"]) {
      const prof = page.getByTestId(`kit-${p}-profile`);
      await expect(prof.getByTestId("this-post")).toHaveCount(1);
      await expect(prof.getByText("This post", { exact: true })).toBeVisible();
    }
    // No numbers stand in for counts we don't have.
    const text = await page.locator("main").innerText();
    expect(text).not.toMatch(/\d[\d,.]*K?[ \t]*(followers|following|likes|views|comments|shares)/i);

    // X: "Show this thread" in the timeline; the opened thread joined by the line, "2/3".
    await expect(page.getByTestId("kit-x-feed").getByText("Show this thread")).toBeVisible();
    const opened = page.getByTestId("kit-x-opened");
    await expect(opened.getByText("2/3")).toBeVisible();
    await expect(opened.getByTestId("thread-line")).toHaveCount(1);
    // Facebook: one over two, "+3" on the last of six photos.
    await expect(page.getByTestId("kit-facebook-feed").getByText("+3")).toBeVisible();

    await noSidewaysScroll(page);
  });

  test("the kits aren't in the sidebar or More", async ({ page }) => {
    await ready(page, "/review/kits");
    await expect(page.getByRole("link", { name: /kits/i })).toHaveCount(0);
    await ready(page, "/more");
    await expect(page.getByRole("link", { name: /kits/i })).toHaveCount(0);
  });

  test("screenshots of each kit (to compare with Figma)", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop-1440", "one size is enough for the kit pictures");
    await ready(page, "/review/kits");
    for (const p of ["instagram", "facebook", "x", "linkedin", "tiktok"]) {
      const section = page.getByRole("region", {
        name: new RegExp(`${p === "x" ? "^X" : p} kit`, "i"),
      });
      await section.scrollIntoViewIfNeeded();
      await expect(section).toHaveScreenshot(`kit-${p}.png`);
    }
  });
});
