import { expect, test } from "@playwright/test";
import {
  noSidewaysScroll,
  pickPlatform,
  ready,
  signInAs,
  stubSupabase,
  tapTargetsOk,
} from "./helpers";

const ROUTES = [
  "/overview",
  "/instagram",
  "/tiktok",
  "/competitors",
  // "/calendar" and "/ideas" have their own specs with data (calendar.spec.ts, ideas.spec.ts).
  "/settings",
  "/more",
  "/dev/components",
];

test.beforeEach(async ({ page }) => {
  await stubSupabase(page);
  await signInAs(page);
});

for (const path of ROUTES) {
  test(`${path} renders and fits`, async ({ page }, info) => {
    await ready(page, path);
    await noSidewaysScroll(page);
    if (info.project.name === "mobile-390") await tapTargetsOk(page);
    await expect(page).toHaveScreenshot(`${path.slice(1).replace("/", "-")}.png`, {
      fullPage: true,
    });
  });
}

test("the right navigation shows at each size", async ({ page }, info) => {
  await ready(page, "/overview");
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  const rail = page.getByRole("complementary", { name: "Navigation rail" });
  const tabs = page.getByRole("navigation", { name: "Main" }).filter({ hasText: "More" });
  if (info.project.name === "mobile-390") {
    await expect(tabs).toBeVisible();
    await expect(sidebar).toBeHidden();
    await expect(rail).toBeHidden();
  } else if (info.project.name === "tablet-768") {
    await expect(tabs).toBeHidden();
    await expect(sidebar).toBeHidden();
    await expect(rail).toBeVisible();
  } else {
    await expect(sidebar).toBeVisible();
    await expect(rail).toBeHidden();
  }
});

test("Platforms group (3 Dec): closed on Overview, open on a platform page; credits as a count", async ({
  page,
}, info) => {
  test.skip(info.project.name === "mobile-390", "Phones use the bottom tabs (Social).");
  await ready(page, "/overview");
  const nav = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
  const group = nav.getByRole("button", { name: "Platforms" });
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await expect(nav.getByRole("link", { name: "Instagram" })).toHaveCount(0);
  await group.click();
  await expect(group).toHaveAttribute("aria-expanded", "true");
  await nav.getByRole("link", { name: "TikTok" }).click();
  await expect(page).toHaveURL(/\/tiktok$/);
  // On a platform page it's open by itself, with the page marked.
  await ready(page, "/instagram");
  await expect(group).toHaveAttribute("aria-expanded", "true");
  await expect(nav.getByRole("link", { name: "Instagram" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  // The sidebar keeps a count only; the meter and reset date are on Usage.
  const meter = page
    .getByRole("meter", { name: "Firecrawl credits left" })
    .filter({ visible: true });
  await expect(meter).toBeVisible();
  await expect(page.getByText(/resets/).filter({ visible: true })).toHaveCount(0);
  await expect(nav).toHaveScreenshot(`nav-platforms-${info.project.name}.png`);
  // Opens and closes smoothly (200 ms); no animation with reduced motion.
  const panel = page.locator(`#${await group.getAttribute("aria-controls")}`);
  await expect(panel).toHaveCSS("transition-duration", "0.2s");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(panel).toHaveCSS("transition-property", "none");
});

test("brand pills: 4 max (2 on phones), selection carries from Instagram to TikTok", async ({
  page,
}, info) => {
  await ready(page, "/instagram");
  const pills = page.getByRole("group", { name: "Brands" });
  const phone = info.project.name === "mobile-390";
  for (const name of phone ? ["Hims", "Ro"] : ["Hims", "Ro", "Hers", "Found"])
    await pills.getByRole("button", { name, exact: true }).click();
  await expect(
    pills.getByRole("button", { name: phone ? "Hers" : "LifeMD", exact: true }),
  ).toHaveAttribute("aria-disabled", "true");

  // In-app navigation keeps the shared selection (a full reload would reset it).
  if (info.project.name === "mobile-390") {
    await pickPlatform(page, "TikTok", true); // Social tab's "Platform" chip → sheet (Slice 16b)
  } else {
    await page.getByRole("link", { name: "TikTok" }).first().click();
  }
  await expect(page).toHaveURL(/\/tiktok$/);
  await expect(pills.getByRole("button", { name: "Hims", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("dialog / sheet and toast", async ({ page }, info) => {
  await ready(page, "/dev/components");

  await page.getByRole("button", { name: "Open responsive dialog" }).click();
  const dialog = page.getByRole("dialog", { name: "Clear saved pull?" });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveScreenshot("modal-open.png");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "Success toast" }).click();
  await expect(page.getByRole("status")).toContainText("Pull complete");
  await expect(page).toHaveScreenshot("toast.png");

  if (info.project.name === "mobile-390") {
    // The floating Blip button hides while a sheet is open.
    await page.getByRole("button", { name: "Open bottom sheet" }).click();
    await expect(page.getByRole("dialog", { name: "Pull the latest posts?" })).toBeVisible();
    await expect(page.locator("button.fixed[aria-label='Ask Blip']")).toBeHidden();
  }
});

test("close X (3 Dec): sheets, Ask Blip and notifications close on X, Esc and outside", async ({
  page,
}, info) => {
  await ready(page, "/dev/components");
  // A sheet: the X top right…
  const openSheet = () => page.getByRole("button", { name: "Open bottom sheet" }).click();
  const sheet = page.getByRole("dialog", { name: "Pull the latest posts?" });
  await openSheet();
  await expect(sheet.getByRole("button", { name: "Close" })).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
  // …Esc, and a click outside still close it.
  await openSheet();
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await openSheet();
  await expect(sheet).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(sheet).toBeHidden();

  // Ask Blip: the X at every size.
  await ready(page, "/overview");
  await page.keyboard.press("/");
  const blip = page.getByRole("dialog", { name: "Ask Blip" });
  await expect(blip).toBeVisible();
  await blip.getByRole("button", { name: "Close" }).click();
  await expect(blip).toBeHidden();

  // Notifications (the popover from tablet up; phones open a page).
  if (info.project.name !== "mobile-390") {
    await page
      .getByRole("button", { name: /^Notifications/ })
      .first()
      .click();
    const panel = page.getByRole("dialog", { name: "Notifications" });
    await expect(panel).toBeVisible();
    await panel.getByRole("button", { name: "Close" }).click();
    await expect(panel).toBeHidden();
  }
});

test('"/" opens Ask Blip', async ({ page }) => {
  await ready(page, "/overview");
  await page.keyboard.press("/");
  await expect(page.getByRole("dialog", { name: "Ask Blip" })).toBeVisible();
});
