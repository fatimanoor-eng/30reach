import { expect, test, type Page, type Route } from "@playwright/test";
import { appUrl, noSidewaysScroll, signInAs, stubSupabase, tapTargetsOk } from "./helpers";

/*
 * Notifications N2 / N3 on the card (Figma 20b / M25 / 20d): comments with replies, Resolve, @mentions,
 * "Send to someone", the reviewer row and Approve. In-memory card_comments / card_reviews; nothing
 * reaches Supabase. (The database side — triggers, RLS, send_card — is checked against Postgres.)
 */
test.use({ timezoneId: "UTC" });

const NOW = new Date("2026-11-30T15:00:00Z");
const ago = (mins: number) => new Date(NOW.getTime() - mins * 60_000).toISOString();
const ME = "00000000-0000-4000-8000-000000000001";
const RYAN = "00000000-0000-4000-8000-0000000000a1";
const HAMZA = "00000000-0000-4000-8000-0000000000a2";
const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

const CARD = {
  id: "k2",
  date: "2026-12-04",
  title: "Holiday eating, no guilt",
  platform: "tiktok",
  format: "video",
  hook: "“You don’t have to skip the party to stay on track.”",
  caption: null,
  visual_idea: null,
  status: "drafting",
  origin: "manual",
  idea_id: null,
  updated_at: ago(120),
  compliance_status: null,
  compliance_notes: null,
  creator: { full_name: "Fatima Noor" },
};
const person = (id: string, full_name: string, email: string) => ({
  id,
  email,
  full_name,
  role: "member",
  disabled_at: null,
  last_sign_in_at: null,
  created_at: "2026-11-01T00:00:00Z",
});
const TEAM = [
  person(ME, "Fatima Noor", "fatima.noor@breakthirty.com"),
  person(RYAN, "Ryan Lee", "ryan@breakthirty.com"),
  person(HAMZA, "Hamza Ali", "hamza@breakthirty.com"),
];
const COMMENTS = [
  {
    id: "c1",
    card_id: "k2",
    parent_id: null,
    author_id: RYAN,
    body: "Hook is great. Can the cover feel warmer? Right now it reads a bit clinical.",
    mentions: [],
    resolved_at: null,
    created_at: ago(120),
    author: { full_name: "Ryan Lee", email: "ryan@breakthirty.com" },
  },
  {
    id: "c2",
    card_id: "k2",
    parent_id: "c1",
    author_id: ME,
    body: "On it @Ryan. Trying the cream layout and a softer photo.",
    mentions: [RYAN],
    resolved_at: null,
    created_at: ago(60),
    author: { full_name: "Fatima Noor", email: "fatima.noor@breakthirty.com" },
  },
  {
    id: "c3",
    card_id: "k2",
    parent_id: null,
    author_id: HAMZA,
    body: "Old note about the date.",
    mentions: [],
    resolved_at: ago(30),
    created_at: ago(300),
    author: { full_name: "Hamza Ali", email: "hamza@breakthirty.com" },
  },
];

async function setup(page: Page, { reviews = [] as unknown[] } = {}) {
  const calls: { method: string; body: unknown }[] = [];
  const comments = COMMENTS.map((c) => ({ ...c }));
  const card = { ...CARD };
  await page.clock.setFixedTime(NOW);
  await stubSupabase(page);
  await signInAs(page);
  await page.route("**/rest/v1/rpc/team_members", (r) => r.fulfill(json(TEAM)));
  await page.route("**/rest/v1/calendar_cards**", (r: Route) => {
    const req = r.request();
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    if (req.method() === "GET") return r.fulfill(json(single ? card : [card]));
    const body = req.postDataJSON();
    calls.push({ method: `${req.method()} card`, body });
    Object.assign(card, body);
    return r.fulfill(json(single ? card : [card]));
  });
  await page.route("**/rest/v1/holiday_cache**", (r) => r.fulfill(json([])));
  await page.route("**/functions/v1/holidays**", (r) =>
    r.fulfill(json({ year: 2026, data: [], fetchedAt: NOW.toISOString(), stale: false })),
  );
  await page.route("**/rest/v1/card_comments**", (r: Route) => {
    const req = r.request();
    if (req.method() === "GET") return r.fulfill(json(comments));
    const raw = req.postDataJSON();
    const body = Array.isArray(raw) ? raw[0] : raw; // supabase-js may send a one-row array
    calls.push({ method: `${req.method()} comment`, body });
    if (req.method() === "POST") {
      comments.push({
        id: `c${comments.length + 1}`,
        card_id: "k2",
        parent_id: null,
        author_id: ME,
        resolved_at: null,
        created_at: NOW.toISOString(),
        author: { full_name: "Fatima Noor", email: "fatima.noor@breakthirty.com" },
        ...body,
      });
      return r.fulfill({ status: 201, body: "" });
    }
    const id = new URL(req.url()).searchParams.get("id")?.replace("eq.", "");
    Object.assign(
      comments.find((c) => c.id === id)!,
      body,
    );
    return r.fulfill({ status: 204, body: "" });
  });
  await page.route("**/rest/v1/card_reviews**", (r) => r.fulfill(json(reviews)));
  await page.route("**/rest/v1/rpc/send_card", (r) => {
    calls.push({ method: "RPC send_card", body: r.request().postDataJSON() });
    return r.fulfill(json(1));
  });
  return { calls };
}

const phone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

async function open(page: Page, extra = "") {
  await page.goto(appUrl(`/calendar?date=2026-12-04&card=k2${extra}`));
  await page.locator("h1").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  const dialog = page.getByRole("dialog", { name: /Holiday eating/ });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** The comments: the Comments tab from 768 px, the M25 sheet on phones. */
async function openComments(page: Page) {
  const dialog = page.getByRole("dialog", { name: /Holiday eating/ });
  if (phone(page)) {
    await dialog.getByRole("button", { name: /^Comments/ }).click();
    const sheet = page.getByRole("dialog", { name: /^Comments ·/ });
    await expect(sheet).toBeVisible();
    return sheet;
  }
  await dialog.getByRole("radio", { name: "Comments 3" }).click();
  return dialog;
}

test("comments: threads, replies, mentions highlighted, resolved folded away", async ({
  page,
}, info) => {
  await setup(page);
  await open(page);
  const box = await openComments(page);
  await expect(box.getByText("Hook is great.", { exact: false })).toBeVisible();
  await expect(box.getByText("@Ryan", { exact: true })).toBeVisible(); // highlighted mention
  await expect(box.getByText("Old note about the date.")).toBeHidden();
  await box.getByRole("button", { name: "1 resolved · Show" }).click();
  await expect(box.getByText("Old note about the date.")).toBeVisible();
  await box.getByRole("button", { name: "1 resolved · Hide" }).click();
  await page.waitForTimeout(300);
  await noSidewaysScroll(page);
  if (phone(page)) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`comments-${info.project.name}.png`);
});

test("comments: @ lists the team; the mention is sent with the comment", async ({ page }) => {
  const { calls } = await setup(page);
  await open(page);
  const box = await openComments(page);
  const input = box.getByRole("combobox", { name: "Add a comment" });
  await input.click();
  await input.pressSequentially("Looks good to me. @Ry");
  const list = box.getByRole("listbox", { name: "Mention someone" });
  await expect(list.getByRole("option")).toHaveCount(1);
  await expect(box.getByText("Only the Breakthirty team can be mentioned")).toBeVisible();
  await input.press("Enter"); // picks Ryan
  await expect(input).toHaveValue("Looks good to me. @Ryan ");
  await input.press("Enter"); // posts
  await expect(input).toHaveValue("");
  expect(calls.find((c) => c.method === "POST comment")?.body).toMatchObject({
    card_id: "k2",
    parent_id: null,
    body: "Looks good to me. @Ryan",
    mentions: [RYAN],
  });
  await expect(box.getByText("Looks good to me.", { exact: false })).toBeVisible();
});

test("comments: Reply goes under the thread; Resolve folds it away", async ({ page }) => {
  const { calls } = await setup(page);
  await open(page);
  const box = await openComments(page);
  await box.getByRole("button", { name: "Reply" }).first().click();
  const reply = box.getByRole("combobox", { name: "Reply to Ryan" });
  await expect(reply).toBeFocused();
  await reply.fill("Done, have a look");
  await reply.press("Enter");
  expect(calls.find((c) => c.method === "POST comment")?.body).toMatchObject({
    parent_id: "c1",
    body: "Done, have a look",
    mentions: [],
  });
  await box.getByRole("button", { name: "Resolve", exact: true }).click();
  expect(calls.find((c) => c.method === "PATCH comment")?.body).toMatchObject({
    resolved_at: expect.any(String),
  });
  await expect(box.getByRole("button", { name: "2 resolved · Show" })).toBeVisible();
});

test("a notification's link opens the comments and marks the comment", async ({ page }) => {
  await setup(page);
  await open(page, "&comment=c2");
  const where = phone(page)
    ? page.getByRole("dialog", { name: "Comments · 3" })
    : page.getByRole("dialog", { name: /Holiday eating/ });
  await expect(where.locator("#comment-c2")).toHaveClass(/bg-flash/);
});

test("Send to someone: pick people, Approve or a look, a note", async ({ page }, info) => {
  const { calls } = await setup(page);
  const dialog = await open(page);
  await dialog.getByRole("button", { name: phone(page) ? "Send" : "Send to someone" }).click();
  const form = page.getByRole("dialog", { name: "Send for review" });
  await expect(form).toBeVisible();
  await expect(form.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  await form.getByRole("checkbox", { name: "Ryan Lee" }).check();
  await form.getByRole("radio", { name: "Just have a look" }).click();
  await form.getByRole("textbox", { name: "Note (optional)" }).fill("Cover options are in");
  await page.waitForTimeout(300);
  await expect(page).toHaveScreenshot(`send-card-${info.project.name}.png`);
  await form.getByRole("button", { name: "Send to Ryan" }).click();
  await expect(page.getByText("Sent to Ryan")).toBeVisible();
  expect(calls.find((c) => c.method === "RPC send_card")?.body).toEqual({
    p_card: "k2",
    p_people: [RYAN],
    p_kind: "look",
    p_note: "Cover options are in",
  });
});

test("the person asked to approve sees the reviewer row and Approve", async ({ page }, info) => {
  const { calls } = await setup(page, {
    reviews: [
      {
        id: "r1",
        reviewer_id: ME,
        kind: "approve",
        note: "Cover is final",
        requested_at: ago(120),
        reviewer: { full_name: "Fatima Noor", email: "fatima.noor@breakthirty.com" },
        requester: { full_name: "Ryan Lee", email: "ryan@breakthirty.com" },
      },
    ],
  });
  const dialog = await open(page);
  await expect(dialog.getByText("Reviewer", { exact: true })).toBeVisible();
  await expect(dialog.getByText("asked 2 h ago")).toBeVisible();
  await expect(dialog.getByText("“Cover is final” · Ryan")).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page).toHaveScreenshot(`reviewer-${info.project.name}.png`);
  await dialog.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText("Approved “Holiday eating, no guilt”")).toBeVisible();
  expect(calls.find((c) => c.method === "PATCH card")?.body).toMatchObject({ status: "approved" });
});
