import { expect, test, type Page, type Request } from "@playwright/test";
import { noSidewaysScroll, ready, signInAs, stubSupabase, tapTargetsOk } from "./helpers";

/*
 * Settings → Notifications (1 Dec 2026): one in-app switch per type, saved per person in
 * notification_settings; credits low for admins only; Email greyed "Coming soon". The bell's
 * "Notification settings ›" opens this section (#notifications). Every call is stubbed.
 */
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

async function setup(
  page: Page,
  opts: {
    role?: "admin" | "member";
    row?: Record<string, boolean>;
    failSave?: boolean;
    failLoad?: boolean;
  } = {},
) {
  await stubSupabase(page, { role: opts.role ?? "admin", full_name: "Fatima Noor" });
  await signInAs(page);
  const sent: Request[] = [];
  await page.route("**/rest/v1/notification_settings**", (r) => {
    const method = r.request().method();
    if (method === "GET")
      return opts.failLoad
        ? r.fulfill(json({ message: "boom" }, 500))
        : r.fulfill(json(opts.row ? [opts.row] : []));
    sent.push(r.request());
    if (opts.failSave) return r.fulfill(json({ message: "boom" }, 500));
    // PATCH … select=user_id: the row exists only when the test gave one.
    if (method === "PATCH") return r.fulfill(json(opts.row ? [{ user_id: "me" }] : []));
    return r.fulfill({ status: 201, body: "" });
  });
  return { sent };
}

const card = (page: Page) => page.locator("#notifications");

test("Notifications card: one switch per type, all on, email coming soon", async ({
  page,
}, info) => {
  await setup(page);
  await ready(page, "/settings#notifications");
  const c = card(page);
  await expect(c.getByRole("heading", { name: "Notifications" })).toBeVisible();
  const inApp = c.getByRole("switch", { name: / in the app$/ });
  await expect(inApp).toHaveCount(6);
  for (const s of await inApp.all()) await expect(s).toHaveAttribute("aria-checked", "true");
  const email = c.getByRole("switch", { name: /by email \(coming soon\)$/ });
  await expect(email).toHaveCount(6);
  for (const s of await email.all()) await expect(s).toBeDisabled();
  await expect(c.getByText("Coming soon")).toBeVisible();
  // #notifications brought the section into view.
  await expect(c.getByRole("heading", { name: "Notifications" })).toBeInViewport();
  await noSidewaysScroll(page);
  if (isPhone(page)) await tapTargetsOk(page);
  // Taller than a phone screen: give the page room so the shot isn't stitched under the sticky app bar.
  if (isPhone(page)) await page.setViewportSize({ width: 390, height: 1300 });
  await expect(c).toHaveScreenshot(`notification-settings-${info.project.name}.png`);
});

test("switching mentions off saves it for me (creates my row the first time)", async ({ page }) => {
  const { sent } = await setup(page);
  await ready(page, "/settings#notifications");
  const mentions = card(page).getByRole("switch", { name: "Mentions in the app" });
  await mentions.click();
  await expect(mentions).toHaveAttribute("aria-checked", "false");
  await expect.poll(() => sent.map((r) => r.method())).toEqual(["PATCH", "POST"]);
  expect(sent[0].url()).toContain("user_id=eq.");
  expect(sent[0].postDataJSON()).toMatchObject({ inapp_mention: false });
  expect(sent[1].postDataJSON()).toMatchObject({
    inapp_mention: false,
    user_id: expect.any(String),
  });
});

test("a saved row is shown; changing it only updates", async ({ page }) => {
  const { sent } = await setup(page, { row: { inapp_comment: false, inapp_pull_finished: false } });
  await ready(page, "/settings#notifications");
  const c = card(page);
  await expect(
    c.getByRole("switch", { name: "Comments on your cards and ideas in the app" }),
  ).toHaveAttribute("aria-checked", "false");
  await expect(c.getByRole("switch", { name: "Pulls you started in the app" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await expect(c.getByRole("switch", { name: "Mentions in the app" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await c.getByRole("switch", { name: "Pulls you started in the app" }).click();
  await expect.poll(() => sent.map((r) => r.method())).toEqual(["PATCH"]);
  expect(sent[0].postDataJSON()).toMatchObject({ inapp_pull_finished: true });
});

test("members don't see credits low", async ({ page }) => {
  await setup(page, { role: "member" });
  await ready(page, "/settings#notifications");
  const c = card(page);
  await expect(c.getByRole("switch", { name: / in the app$/ })).toHaveCount(5);
  await expect(c.getByText("Credits low")).toHaveCount(0);
});

test("a failed save puts the switch back and says so", async ({ page }) => {
  await setup(page, { failSave: true });
  await ready(page, "/settings#notifications");
  const replies = card(page).getByRole("switch", { name: "Replies to your comments in the app" });
  await replies.click();
  await expect(card(page).getByRole("alert")).toHaveText(
    "Couldn’t save that change. Please try again.",
  );
  await expect(replies).toHaveAttribute("aria-checked", "true");
});

test("a failed load offers Try again", async ({ page }) => {
  await setup(page, { failLoad: true });
  await ready(page, "/settings#notifications");
  await expect(card(page).getByText("Couldn’t load your notification settings.")).toBeVisible({
    timeout: 15_000,
  });
  await expect(card(page).getByRole("button", { name: "Try again" })).toBeVisible();
  // Email stays readable (it doesn't depend on the row).
  await expect(card(page).getByText("Coming soon")).toBeVisible();
});

test("the bell's Notification settings opens this section", async ({ page }) => {
  await setup(page);
  await ready(page, "/overview");
  if (isPhone(page)) {
    await page.getByRole("link", { name: /^Notifications/ }).click();
    await page.getByRole("link", { name: "Notification settings" }).click();
  } else {
    await page.getByRole("button", { name: /^Notifications/ }).click();
    await page
      .getByRole("dialog", { name: "Notifications" })
      .getByRole("link", { name: "Notification settings" })
      .click();
  }
  await expect(page).toHaveURL(/\/c\/obu-health\/settings#notifications$/);
  await expect(card(page).getByRole("heading", { name: "Notifications" })).toBeInViewport();
});
