import { expect, test } from "@playwright/test";
import { noSidewaysScroll, ready, signInAs, stubSupabase, tapTargetsOk } from "./helpers";

// Notifications N1 (Figma 20a popover; M24 phone page). Fixed clock so "12 MIN", "YESTERDAY" are stable.
const NOW = new Date("2026-11-30T15:00:00Z");
const ago = (mins: number) => new Date(NOW.getTime() - mins * 60_000).toISOString();
const OBU_ID = "client-1"; // OBU in helpers.ts

const row = (o: Record<string, unknown>) => ({
  actor_id: null,
  client_id: OBU_ID,
  card_id: null,
  idea_id: null,
  comment_id: null,
  detail: null,
  link: null,
  read_at: null,
  actor: null,
  ...o,
});
const NOTIFICATIONS = [
  row({
    id: "n1",
    type: "mention",
    actor_id: "u2",
    card_id: "k1",
    title: "Holiday eating, no guilt",
    link: "/calendar?date=2026-12-01&card=k1",
    created_at: ago(12),
    actor: { full_name: "Ryan Lee", email: "ryan@breakthirty.com" },
  }),
  row({
    id: "n2",
    type: "comment",
    actor_id: "u3",
    idea_id: "i1",
    title: "Myth vs fact: GLP-1",
    link: "/ideas?idea=i1",
    created_at: ago(60),
    actor: { full_name: "Hamza Ali", email: "hamza@breakthirty.com" },
  }),
  row({
    id: "n3",
    type: "pull_finished",
    title: "Your pull finished",
    detail: "214 posts from 6 brands, 71 credits",
    link: "/overview",
    created_at: ago(240),
    read_at: ago(200),
  }),
  row({
    id: "n4",
    type: "credits_low",
    client_id: null,
    title: "Firecrawl credits are low",
    detail: "120 left until 5 Dec",
    link: "/usage",
    created_at: ago(2 * 24 * 60),
    read_at: ago(2 * 24 * 60 - 5),
  }),
];

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await stubSupabase(page);
  await signInAs(page);
  await page.route("**/rest/v1/notifications**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(NOTIFICATIONS),
        })
      : route.fulfill({ status: 204, body: "" }),
  );
});

test("the bell shows 2 unread and opens the list", async ({ page }, info) => {
  await ready(page, "/overview");
  if (info.project.name === "mobile-390") {
    await page.getByRole("link", { name: "Notifications, 2 unread" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
    await expect(page.getByText("Ryan mentioned you on Holiday eating, no guilt")).toBeVisible();
    await noSidewaysScroll(page);
    await tapTargetsOk(page);
    await expect(page).toHaveScreenshot("notifications-page.png", { fullPage: true });
    return;
  }
  await page.getByRole("button", { name: "Notifications, 2 unread" }).click();
  const panel = page.getByRole("dialog", { name: "Notifications" });
  await expect(panel).toBeVisible();
  await expect(panel.getByText("2 new")).toBeVisible();
  await expect(panel.getByText("Today", { exact: true })).toBeVisible();
  await expect(panel.getByText("Earlier", { exact: true })).toBeVisible();
  await noSidewaysScroll(page);
  await expect(page).toHaveScreenshot("notifications-popover.png");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});

test("Mentions shows only mentions", async ({ page }) => {
  await ready(page, "/notifications");
  await page.getByRole("radio", { name: "Mentions 1" }).click();
  await expect(page.getByText("Ryan mentioned you on Holiday eating, no guilt")).toBeVisible();
  await expect(page.getByText("Hamza commented on your idea")).toBeHidden();
});

test("opening one marks it read and goes to the card", async ({ page }) => {
  await ready(page, "/notifications");
  const patch = page.waitForRequest(
    (r) => r.url().includes("/rest/v1/notifications") && r.method() === "PATCH",
  );
  await page.getByRole("button", { name: /^Unread\. Ryan mentioned you/ }).click();
  const req = await patch;
  expect(req.url()).toContain("id=in.%28n1%29");
  await expect(page).toHaveURL(/\/c\/obu-health\/calendar\?date=2026-12-01&card=k1/);
});

test("Mark all as read clears the count", async ({ page }) => {
  await ready(page, "/notifications");
  await page.getByRole("button", { name: "Mark all read" }).click();
  await expect(page.getByRole("button", { name: "Mark all read" })).toBeHidden();
  await expect(page.getByRole("button", { name: /^Unread\./ })).toHaveCount(0);
});
