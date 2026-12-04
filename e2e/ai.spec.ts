import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { readFileSync } from "node:fs";
import { noSidewaysScroll, signInAs, stubSupabase, tapTargetsOk, appUrl } from "./helpers";
import { COMPETITORS, makePosts, NOW } from "./overview-fixtures";

/*
 * Slice 11 AI: Ask Blip (12 / M11), Plan {month} (10), the 09 health-claim check and Suggest hooks.
 * The four Edge Functions are stubbed here: nothing reaches Supabase or Groq.
 */
test.use({ timezoneId: "UTC" });

const us2026: unknown = JSON.parse(
  readFileSync(
    new URL("../supabase/functions/holidays/fixtures/us-2026.json", import.meta.url),
    "utf8",
  ),
);
const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});
const LATEST = { id: "pull-new", started_at: "2026-11-16T16:20:00Z", status: "done" };
const PREVIOUS = { id: "pull-old", started_at: "2026-11-06T10:00:00Z", status: "done" };
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
/**
 * Text Blip shows in the thread, in full (a half-revealed line doesn't contain it yet). Scoped to the
 * thread because the screen-reader live region holds a second, hidden copy.
 */
const said = (dialog: Locator, text: string | RegExp) =>
  dialog.getByTestId("blip-thread").getByText(text);
/** The reveal is over (Stop is back to Send), so Enter sends instead of finishing the reveal. */
const idle = (dialog: Locator) =>
  expect(dialog.getByRole("button", { name: "Send" })).toBeVisible({ timeout: 10_000 }); // LONG ≈ 5 s of words

const ANSWER = {
  type: "insight",
  lead: "Hims is winning with short doctor Q&A videos on TikTok 🎯",
  points: [
    "Format: 5 of Hims’ 6 TikToks are Q&A videos, averaging 9.8K likes vs 3.1K on Instagram.",
    "Timing: their best posts go out Tue evening, the strongest slot in this pull.",
  ],
  forClient: "For OBU Health: a weekly clinician Q&A on TikTok, under 30 seconds.",
  idea: "A weekly clinician Q&A on TikTok, under 30 seconds.",
  inData: true,
  sources: [
    {
      id: "pull-new-p3",
      brand: "Hims",
      platform: "tiktok",
      format: "video",
      postedAt: "2026-11-09T12:00:00Z",
      url: "https://example.com/hims/1",
      likes: 9800,
      views: 212000,
    },
    {
      id: "pull-new-p4",
      brand: "Hims",
      platform: "instagram",
      format: "reel",
      postedAt: "2026-11-09T12:00:00Z",
      url: "https://example.com/hims/2",
      likes: 3400,
      views: null,
    },
  ],
  pull: { id: LATEST.id, startedAt: LATEST.started_at },
};

// Batch 5: "Plan for" defaults to the next 30 days (17 Nov – 16 Dec 2026 here).
const PLAN = {
  from: "2026-11-17",
  to: "2026-12-16",
  ideas: [
    [
      "2026-11-20",
      "instagram",
      "reel",
      "New year, no crash diets",
      "New Year’s Day. Reels are winning right now.",
    ],
    [
      "2026-11-24",
      "tiktok",
      "video",
      "Clinician answers: is Dry January worth it?",
      "Q&A videos are Hims’ best TikTok format this month.",
    ],
    [
      "2026-12-01",
      "instagram",
      "carousel",
      "Week 2 check-in: what’s working",
      "Carousels hold attention mid-month; Tue evening works best.",
    ],
    [
      "2026-12-07",
      "instagram",
      "reel",
      "Small steps, big changes",
      "MLK Day. Keep it about service and community, no promos.",
    ],
    [
      "2026-12-08",
      "tiktok",
      "video",
      "Myth vs fact: metabolism",
      "From your idea board. Fits the Myth vs fact series.",
    ],
    [
      "2026-12-15",
      "instagram",
      "carousel",
      "Your first month, honestly",
      "Inspired by Hers’ “3 things nobody tells you”.",
    ],
  ].map(([date, platform, format, title, reason]) => ({
    date,
    platform,
    format,
    title,
    reason,
    sources: [],
  })),
  facts: { events: 4, bestFormat: "Reels", bestTime: "Tue evening", boardIdeas: 2 },
};

type Fn = (route: Route, body: Record<string, unknown>) => Promise<void> | void;

type AiFn = "ask-blip" | "plan-month" | "check-claims" | "suggest-hooks" | "suggest-caption";

async function setup(
  page: Page,
  fns: Partial<Record<AiFn, Fn>> = {},
  opts: { ideas?: Record<string, unknown>[]; cards?: Record<string, unknown>[] } = {},
) {
  await page.clock.setFixedTime(NOW); // 17 Nov 2026
  await stubSupabase(page);
  await signInAs(page);
  await page.route("**/rest/v1/competitors**", (r) => r.fulfill(json(COMPETITORS)));
  await page.route("**/rest/v1/pulls**", (r) =>
    r.fulfill(json(r.request().url().includes("status=eq.running") ? null : [LATEST, PREVIOUS])),
  );
  const posts: Record<string, unknown[]> = {
    [LATEST.id]: makePosts(LATEST.id, new Date(LATEST.started_at), { boost: { "c-hims": 1.6 } }),
    [PREVIOUS.id]: makePosts(PREVIOUS.id, new Date(PREVIOUS.started_at), { prefix: "old-" }),
  };
  await page.route("**/rest/v1/posts**", (r) => {
    const id = new URL(r.request().url()).searchParams.get("pull_id")?.replace("eq.", "") ?? "";
    return r.fulfill(json(posts[id] ?? []));
  });

  // Ideas: GET lists, POST is recorded (Add idea to board / Plan {month}).
  const added: Record<string, unknown>[] = [];
  await page.route("**/rest/v1/ideas**", (r) => {
    const req = r.request();
    if (req.method() === "POST") {
      const body = req.postDataJSON();
      added.push(...(Array.isArray(body) ? body : [body]));
      return r.fulfill({ status: 201, body: "" });
    }
    // 3 Dec: "is this Blip idea on the board already?" (addAiIdeaOnce) looks it up by its words.
    const note = new URL(req.url()).searchParams.get("note");
    if (note) {
      const hit = added.find((i) => `eq.${i.note}` === note);
      const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
      const rows = hit ? [{ id: hit.id }] : [];
      return r.fulfill(json(single ? (rows[0] ?? null) : rows));
    }
    return r.fulfill(json(opts.ideas ?? []));
  });
  // plan_idea: the card on the chosen day (status Idea; origin 'ai' for AI ideas, in SQL).
  const planCalls: Record<string, string>[] = [];
  await page.route("**/rest/v1/rpc/plan_idea", (r) => {
    const body = r.request().postDataJSON() as Record<string, string>;
    planCalls.push(body);
    return r.fulfill(
      json({ id: `card-${planCalls.length}`, date: body.p_date, title: body.p_title }),
    );
  });

  // Calendar: one card (Figma 09) + holidays.
  const cards = [
    {
      id: "k2",
      date: "2026-12-04",
      title: "Holiday eating, no guilt",
      platform: "tiktok",
      format: "video",
      hook: "“You don’t have to skip the party to stay on track.”",
      caption:
        "Three small things our clinicians suggest for holiday dinners: eat before you go, start with protein, and skip the guilt.",
      visual_idea: "Talking head, clinician in kitchen, 3 quick text cards. 25–35 s.",
      status: "drafting",
      origin: "manual",
      idea_id: null,
      updated_at: "2026-11-17T10:00:00Z",
      compliance_status: null,
      compliance_notes: null,
      creator: { full_name: "Fatima Noor" },
    } as Record<string, unknown>,
    ...(opts.cards ?? []),
  ];
  const cardWrites: Record<string, unknown>[] = [];
  await page.route("**/rest/v1/calendar_cards**", (r) => {
    const req = r.request();
    const id = new URL(req.url()).searchParams.get("id")?.replace("eq.", "");
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    if (req.method() === "PATCH") {
      const body = req.postDataJSON();
      cardWrites.push(body);
      Object.assign(
        cards.find((c) => c.id === id)!,
        body,
      );
      return r.fulfill(json(single ? cards.find((c) => c.id === id) : []));
    }
    if (id) return r.fulfill(json(cards.find((c) => c.id === id) ?? null));
    return r.fulfill(json(cards));
  });
  await page.route("**/rest/v1/holiday_cache**", (r) => {
    const year = new URL(r.request().url()).searchParams.get("year");
    const single = (r.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const row = { data: us2026, fetched_at: "2026-11-01T00:00:00Z" };
    if (year === "eq.2026") return r.fulfill(json(single ? row : [row]));
    return single
      ? r.fulfill(json({ code: "PGRST116", message: "no rows" }, 406))
      : r.fulfill(json([]));
  });
  await page.route("**/functions/v1/holidays**", (r) => {
    const { year } = r.request().postDataJSON() as { year: number };
    return r.fulfill(
      json({
        year,
        data: [
          {
            date: `${year}-01-01`,
            localName: "New Year's Day",
            name: "New Year's Day",
            global: true,
            types: ["Public"],
          },
        ],
        fetchedAt: NOW.toISOString(),
        stale: false,
      }),
    );
  });

  // The AI functions (each test passes what it needs).
  const sent: Record<string, Record<string, unknown>[]> = {};
  for (const name of [
    "ask-blip",
    "plan-month",
    "check-claims",
    "suggest-hooks",
    "suggest-caption",
  ] as const) {
    await page.route(`**/functions/v1/${name}**`, async (r) => {
      const body = r.request().postDataJSON() as Record<string, unknown>;
      (sent[name] ??= []).push(body);
      const fn = fns[name];
      if (fn) return fn(r, body);
      return r.fulfill(json({ error: "ai_unavailable" }, 502));
    });
  }
  return { added, sent, cardWrites, planCalls };
}

async function open(page: Page, path: string) {
  await page.goto(appUrl(path));
  await page.locator("h1").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}

async function openAskBlip(page: Page) {
  if (isPhone(page)) await page.locator("button.fixed[aria-label='Ask Blip']").click();
  else await page.getByRole("button", { name: "Ask Blip" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Ask Blip" });
  await expect(dialog).toBeVisible();
  return dialog;
}

// ───────────────────────────── Ask Blip (12 / M11)

test("Ask Blip — answers from the pull, cites posts, adds the idea (12 / M11)", async ({
  page,
}, info) => {
  let release!: () => void;
  const answered = new Promise<void>((resolve) => (release = resolve));
  const { added, sent } = await setup(page, {
    "ask-blip": async (r) => {
      await answered; // hold the answer so the typing dots can be checked
      await r.fulfill(json(ANSWER));
    },
  });
  await open(page, "/overview");
  const dialog = await openAskBlip(page);

  // Greeting written by code (no request), the pull it reads, and the chips.
  await expect(
    dialog.getByText(/Hey Fatima! 👋 I’ve read the 16 Nov pull, \d+ posts from 6 brands/),
  ).toBeVisible();
  await expect(dialog.getByText(/pull from 16 NOV/i).filter({ visible: true })).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "What changed since the last pull?" }),
  ).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Give me 3 post ideas for OBU" })).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Ask Blip a question" })).toBeFocused();

  await dialog
    .getByRole("textbox", { name: "Ask Blip a question" })
    .fill("Why is Hims doing better on TikTok?");
  await page.keyboard.press("Enter");
  await expect(dialog.getByTestId("blip-typing")).toBeVisible();
  if (isPhone(page)) await tapTargetsOk(page);
  await noSidewaysScroll(page);
  await expect(page).toHaveScreenshot(`ask-blip-typing-${info.project.name}.png`);
  release();
  await expect(said(dialog, ANSWER.lead)).toBeVisible();
  expect(sent["ask-blip"][0]).toMatchObject({
    clientId: "client-1",
    question: "Why is Hims doing better on TikTok?",
    history: [],
  });

  await expect(dialog.getByText("Based on 2 posts")).toBeVisible();
  await expect(
    dialog.getByRole("link", { name: /Hims · TikTok · 9 Nov · 212K views/ }),
  ).toHaveAttribute("href", "https://example.com/hims/1");
  await expect(
    dialog.getByRole("link", { name: /Hims · Instagram · 9 Nov · 3.4K likes/ }),
  ).toBeVisible();

  if (isPhone(page)) await tapTargetsOk(page);
  await noSidewaysScroll(page);
  await expect(page).toHaveScreenshot(`ask-blip-${info.project.name}.png`);

  // Add idea to board → an AI idea with no creator (only admins can delete it).
  await dialog.getByRole("button", { name: "Add idea to board" }).click();
  await expect(dialog.getByText("Saved to idea board ·")).toBeVisible();
  expect(added[0]).toMatchObject({
    kind: "ai",
    note: ANSWER.idea,
    created_by: null,
    platform: "tiktok",
    source_post_id: "pull-new-p3",
  });

  // A follow-up sends the earlier turn as history; closing and reopening keeps the thread.
  await idle(dialog);
  await dialog.getByRole("button", { name: "Give me 3 post ideas for OBU" }).click();
  await expect.poll(() => sent["ask-blip"].length).toBe(2);
  expect((sent["ask-blip"][1].history as unknown[]).length).toBe(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await openAskBlip(page);
  await expect(dialog.getByText("Why is Hims doing better on TikTok?")).toBeVisible();
});

test("Ask Blip — several ideas: each its own Add, Add all, and never twice (3 Dec)", async ({
  page,
}) => {
  const IDEAS = [
    "A weekly clinician Q&A reel",
    "Myth vs fact carousel: GLP-1 edition",
    "Before you start: 3 questions to ask",
  ];
  const { added } = await setup(page, {
    "ask-blip": (r) => r.fulfill(json({ ...ANSWER, ideas: IDEAS })),
  });
  await open(page, "/overview");
  const dialog = await openAskBlip(page);
  const ask = async () => {
    await idle(dialog);
    await dialog.getByRole("textbox", { name: /Ask Blip/ }).fill("Give me 3 post ideas for OBU");
    await page.keyboard.press("Enter");
  };
  await ask();
  const list = dialog.getByRole("list", { name: "Ideas" }).last();
  await expect(list.getByRole("listitem")).toHaveCount(3);
  // The one-idea "Add idea to board" gives way to the list.
  await expect(dialog.getByRole("button", { name: "Add idea to board" })).toHaveCount(0);

  // One on its own…
  await list.getByRole("button", { name: `Add to board: ${IDEAS[0]}` }).click();
  await expect(list.getByRole("listitem").first()).toContainText(/Added ·\s?Open/);
  await expect.poll(() => added.length).toBe(1);
  // …then the rest, with a short confirmation of how many.
  await dialog.getByRole("button", { name: "Add the other 2" }).click();
  await expect(page.getByText("Added 2 ideas to the board")).toBeVisible();
  expect(added.map((i) => i.note)).toEqual(IDEAS);
  expect(added.every((i) => i.kind === "ai")).toBe(true);
  await expect(dialog.getByRole("button", { name: /Add the other|Add all/ })).toHaveCount(0);

  // Asked again: Add all finds them on the board already, so nothing is added twice.
  await ask();
  await dialog.getByRole("button", { name: "Add all 3 to board" }).click();
  await expect(page.getByText("3 were there already.")).toBeVisible();
  expect(added).toHaveLength(3);
});

test("Ask Blip — chat replies: small talk from Groq, bare hi / thanks answered in code", async ({
  page,
}, info) => {
  const CHAT = {
    type: "chat",
    message: "LETS GOOO 🚀 Hims just had a big week, want the top post?",
  };
  const { sent } = await setup(page, { "ask-blip": (r) => r.fulfill(json(CHAT)) });
  await open(page, "/overview");
  const dialog = await openAskBlip(page);
  const box = dialog.getByRole("textbox", { name: "Ask Blip a question" });

  // A bare greeting / thanks never reaches the function, and the lines rotate.
  await box.fill("Hey! 👋");
  await page.keyboard.press("Enter");
  await expect(
    said(
      dialog,
      "Hey Fatima! 👋 Ready when you are. Want to see what changed since the last pull?",
    ),
  ).toBeVisible();
  await idle(dialog);
  await box.fill("hiiii!!");
  await page.keyboard.press("Enter");
  await expect(
    said(dialog, "Hiiii Fatima! 🙌 Let’s find something good. Who should we look at first?"),
  ).toBeVisible();

  // Hype goes to Groq; the chat reply has no sources and nothing to add to the board.
  await idle(dialog);
  await box.fill("lets gooo");
  await page.keyboard.press("Enter");
  await expect(said(dialog, CHAT.message)).toBeVisible();
  expect(sent["ask-blip"]).toHaveLength(1);
  expect(sent["ask-blip"][0]).toMatchObject({ question: "lets gooo", history: [] });
  await expect(dialog.getByText(/Based on \d+ post/)).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Add idea to board" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Copy" })).toHaveCount(0); // insights only

  await idle(dialog);
  await box.fill("thank you!");
  await page.keyboard.press("Enter");
  await expect(
    said(dialog, "Anytime, Fatima! 🙌 Shout if you want to dig into anything else."),
  ).toBeVisible();
  expect(sent["ask-blip"]).toHaveLength(1);

  // Code-written replies aren't sent back as history; Groq's chat reply is.
  await idle(dialog);
  await dialog.getByRole("button", { name: "What changed since the last pull?" }).click();
  await expect.poll(() => sent["ask-blip"].length).toBe(2);
  expect(sent["ask-blip"][1].history).toEqual([{ q: "lets gooo", a: CHAT.message }]);
  await expect(said(dialog, CHAT.message)).toHaveCount(2);

  await idle(dialog);
  if (isPhone(page)) await tapTargetsOk(page);
  await noSidewaysScroll(page);
  await expect(page).toHaveScreenshot(`ask-blip-chat-${info.project.name}.png`);
});

// ───────────────────────────── Ask Blip chat feel: typing dots, reveal, Stop, scroll, a11y

const LONG = {
  ...ANSWER,
  points: Array.from(
    { length: 8 },
    (_, i) =>
      `Point ${i + 1}: Hims posts short clinician Q&A videos on TikTok most weeks, and they keep pulling far more likes than anything else in this pull.`,
  ),
};

test("Ask Blip — typing dots, then a word-by-word reveal; Stop, a key or a tap finishes it", async ({
  page,
}) => {
  test.slow(); // two ~5 s reveals of the long answer; under a full parallel run 30 s is tight
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await setup(page, {
    "ask-blip": async (r) => {
      await held;
      await r.fulfill(json(LONG));
    },
  });
  await open(page, "/overview");
  const dialog = await openAskBlip(page);
  const box = dialog.getByRole("textbox", { name: "Ask Blip a question" });
  const live = dialog.locator('[aria-live="polite"]');

  // Code reply: dots for 400–700 ms, then the reveal.
  await box.fill("hey!");
  await page.keyboard.press("Enter");
  await expect(dialog.getByTestId("blip-typing")).toBeVisible();
  await expect(live).toHaveText("Blip is typing…");
  await expect(dialog.getByTestId("blip-typing")).toHaveCount(0);
  const hey = "Hey Fatima! 👋 Ready when you are. Want to see what changed since the last pull?";
  await expect(live).toHaveText(hey); // announced once, in full, while the words appear
  await expect(said(dialog, hey)).toBeVisible(); // a short line: no need to stop it
  await idle(dialog);

  // Insight: dots until the answer arrives; sources and actions only after the reveal.
  // Each long answer takes ~5 s to reveal, so Stop / a key / a tap always lands mid-reveal.
  const stop = dialog.getByRole("button", { name: "Stop" });
  await box.fill("Why is Hims doing better on TikTok?");
  await page.keyboard.press("Enter");
  await expect(dialog.getByTestId("blip-typing")).toBeVisible();
  release();
  await expect(stop).toBeVisible();
  await expect(dialog.getByText("Based on 2 posts")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Add idea to board" })).toHaveCount(0);
  await expect(live).toContainText(LONG.points[7]);
  await page.keyboard.press("Shift"); // any key
  await expect(said(dialog, LONG.points[7])).toBeVisible();
  await expect(dialog.getByText("Based on 2 posts")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Add idea to board" })).toBeVisible();
  await idle(dialog);

  // Stop finishes it at once and turns back into Send.
  await dialog.getByRole("button", { name: "What changed since the last pull?" }).click();
  await stop.click();
  await idle(dialog);
  await expect(said(dialog, LONG.points[7])).toHaveCount(2);

  // A tap on the message finishes it too.
  await dialog.getByRole("button", { name: "Give me 3 post ideas for OBU" }).click();
  await expect(stop).toBeVisible();
  await dialog.getByTestId("blip-thread").locator("p").filter({ hasText: /^Hims/ }).last().click();
  await idle(dialog);
  await expect(said(dialog, LONG.points[7])).toHaveCount(3);
});

test("Ask Blip — follows the reveal, but not after scrolling up", async ({ page }) => {
  test.slow(); // two long reveals; under a full parallel run 30 s is tight
  await setup(page, { "ask-blip": (r) => r.fulfill(json(LONG)) });
  await open(page, "/overview");
  const dialog = await openAskBlip(page);
  const thread = dialog.getByTestId("blip-thread");
  const atBottom = () =>
    thread.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight < 48);

  await dialog.getByRole("button", { name: "What changed since the last pull?" }).click();
  await idle(dialog);
  await expect.poll(atBottom).toBe(true);

  await dialog.getByRole("button", { name: "Give me 3 post ideas for OBU" }).click();
  await expect(dialog.getByRole("button", { name: "Stop" })).toBeVisible();
  await thread.evaluate((el) => el.scrollTo({ top: 0 }));
  await idle(dialog);
  expect(await thread.evaluate((el) => el.scrollTop)).toBeLessThan(50); // stayed where they were
});

test("Ask Blip — reduced motion: no reveal, the whole answer at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setup(page, { "ask-blip": (r) => r.fulfill(json(LONG)) });
  await open(page, "/overview");
  const dialog = await openAskBlip(page);
  await dialog.getByRole("button", { name: "What changed since the last pull?" }).click();
  await expect(said(dialog, LONG.points[7])).toBeVisible();
  await expect(dialog.getByText("Based on 2 posts")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Stop" })).toHaveCount(0);
  expect(
    await dialog
      .locator(".blip-dot")
      .evaluateAll((els) => els.map((el) => getComputedStyle(el).animationName)),
  ).toEqual([]); // dots are gone by now; their animation is off under reduced motion anyway
});

test("Ask Blip — hesitation offers two starting points; “how do you work?” explains in one line", async ({
  page,
}, info) => {
  const { sent } = await setup(page, { "ask-blip": (r) => r.fulfill(json(ANSWER)) });
  await open(page, "/overview");
  const dialog = await openAskBlip(page);
  const box = dialog.getByRole("textbox", { name: "Ask Blip a question" });
  const thread = dialog.getByTestId("blip-thread");

  await box.fill("ummm");
  await page.keyboard.press("Enter");
  await expect(said(dialog, "No worries, let’s start easy. Pick one 👇")).toBeVisible();
  const start = thread.getByRole("button", { name: "What changed since the last pull?" });
  await expect(start).toBeVisible();
  await expect(thread.getByRole("button", { name: /^What’s working for/ })).toBeVisible();
  expect(sent["ask-blip"] ?? []).toEqual([]); // answered in code
  if (isPhone(page)) await tapTargetsOk(page);
  await noSidewaysScroll(page);
  await expect(page).toHaveScreenshot(`ask-blip-hesitation-${info.project.name}.png`);

  await idle(dialog);
  await box.fill("how do you work?");
  await page.keyboard.press("Enter");
  await expect(
    said(dialog, /^I read the saved pull from 16 Nov: \d+ posts from 6 brands\. No live internet/),
  ).toBeVisible();
  expect(sent["ask-blip"] ?? []).toEqual([]);

  // A starting point asks the real question (Groq), without the code replies as history.
  await idle(dialog);
  await start.click();
  await expect.poll(() => sent["ask-blip"]?.length ?? 0).toBe(1);
  expect(sent["ask-blip"][0]).toMatchObject({
    question: "What changed since the last pull?",
    history: [],
  });
});

test("Ask Blip — rate limit: catches its breath, retries once, then the breather line", async ({
  page,
}) => {
  let calls = 0;
  const { sent } = await setup(page, {
    "ask-blip": (r) =>
      ++calls <= 2
        ? r.fulfill(json({ error: "rate_limited", retryAfter: 1 }, 429))
        : r.fulfill(json({ error: "ai_unavailable" }, 502)),
  });
  await open(page, "/overview");
  const dialog = await openAskBlip(page);
  await dialog.getByRole("button", { name: "What changed since the last pull?" }).click();
  await expect(said(dialog, "One sec, catching my breath…")).toBeVisible();
  // #16: Groq's own wait (1 s here), not always "a minute"; Try again now comes with it.
  await expect(
    dialog.getByText(
      "I need a quick breather. Groq asked me to slow down. Try again in about 5 seconds.",
    ),
  ).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Try again" })).toHaveCount(1);
  expect(sent["ask-blip"]).toHaveLength(2); // one automatic retry, no more
  await dialog.getByRole("button", { name: "What changed since the last pull?" }).click();
  await expect(
    dialog.getByText("Something went wrong on my side. Nothing’s lost, want to try again?"),
  ).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Try again" })).toHaveCount(2);
  expect(sent["ask-blip"]).toHaveLength(3); // other errors aren't retried automatically
});

test("Ask Blip — a rate limit that clears answers after the retry", async ({ page }) => {
  let calls = 0;
  await setup(page, {
    "ask-blip": (r) =>
      ++calls === 1
        ? r.fulfill(json({ error: "rate_limited", retryAfter: 1 }, 429))
        : r.fulfill(json(ANSWER)),
  });
  await open(page, "/overview");
  const dialog = await openAskBlip(page);
  await dialog.getByRole("button", { name: "What changed since the last pull?" }).click();
  await expect(said(dialog, "One sec, catching my breath…")).toBeVisible();
  await expect(said(dialog, ANSWER.lead)).toBeVisible();
  await expect(said(dialog, "One sec, catching my breath…")).toHaveCount(0);
  await expect(dialog.getByText(/quick breather/)).toHaveCount(0);
});

test("Ask Blip — short small talk goes light (no data), data questions don't", async ({ page }) => {
  const CHAT = { type: "chat", message: "hehe 😄 that got me. Want to see what changed?" };
  const { sent } = await setup(page, {
    "ask-blip": (r) =>
      r.fulfill(json((r.request().postDataJSON() as { light?: boolean }).light ? CHAT : ANSWER)),
  });
  await open(page, "/overview");
  const dialog = await openAskBlip(page);
  const box = dialog.getByRole("textbox", { name: "Ask Blip a question" });
  await box.fill("hehehe");
  await page.keyboard.press("Enter");
  await expect(said(dialog, CHAT.message)).toBeVisible();
  expect(sent["ask-blip"][0]).toMatchObject({ question: "hehehe", light: true });

  await idle(dialog);
  await box.fill("how is Hims doing?");
  await page.keyboard.press("Enter");
  await expect(said(dialog, ANSWER.lead)).toBeVisible();
  expect(sent["ask-blip"][1].light).toBeUndefined();
  expect(sent["ask-blip"][1].history).toEqual([{ q: "hehehe", a: CHAT.message }]);
});

test("Ask Blip — “Ask Blip what changed” (05e) opens it with that question", async ({ page }) => {
  const { sent } = await setup(page, { "ask-blip": (r) => r.fulfill(json(ANSWER)) });
  await open(page, "/overview");
  await page.getByRole("button", { name: "Ask Blip what changed" }).click();
  const dialog = page.getByRole("dialog", { name: "Ask Blip" });
  await expect(said(dialog, ANSWER.lead)).toBeVisible();
  expect(sent["ask-blip"]).toHaveLength(1);
  expect(sent["ask-blip"][0].question).toBe("What changed since the last pull?");
});

// ───────────────────────────── Plan {month} (10)

test("Plan — suggestions go to the idea board; nothing reaches the calendar by itself (10)", async ({
  page,
}, info) => {
  const { added, sent, cardWrites } = await setup(page, {
    "plan-month": (r) => r.fulfill(json(PLAN)),
  });
  await open(page, "/calendar?date=2026-12-24");
  await page.getByRole("button", { name: "Plan the next 30 days" }).click();
  const dialog = page.getByRole("dialog", { name: "Plan the next 30 days" });
  await expect(dialog.getByRole("heading", { name: "6 ideas for the next 30 days" })).toBeVisible();
  await expect(dialog.getByText(/^\d+ events? in the next 30 days$/)).toBeVisible();
  await expect(dialog.getByText("Reels win right now")).toBeVisible();

  // Events come from code rules + Nager (Thanksgiving), only inside the range.
  const events = sent["plan-month"][0].events as { date: string; name: string; kind: string }[];
  expect(sent["plan-month"][0]).toMatchObject({ from: "2026-11-17", to: "2026-12-16" });
  expect(events).toContainEqual({ date: "2026-11-26", name: "Thanksgiving Day", kind: "holiday" });
  expect(events.every((e) => e.date >= "2026-11-17" && e.date <= "2026-12-16")).toBe(true);

  if (isPhone(page)) await tapTargetsOk(page);
  await noSidewaysScroll(page);
  await expect(page).toHaveScreenshot(`plan-month-${info.project.name}.png`);

  // Untick two (Figma shows 4 of 6) → "Add 4 to idea board".
  await dialog.getByText("Small steps, big changes").click();
  await dialog.getByText("Your first month, honestly").click();
  await expect(
    dialog.getByRole("checkbox", { name: /Your first month, honestly/ }),
  ).not.toBeChecked();
  await dialog.getByRole("button", { name: "Add 4 to idea board" }).click();
  await expect(page.getByText("Added 4 ideas to the board 💡")).toBeVisible();
  expect(added).toHaveLength(4);
  expect(added[1]).toMatchObject({
    kind: "ai",
    created_by: null,
    note: "Clinician answers: is Dry January worth it?\nWhy: Q&A videos are Hims’ best TikTok format this month.",
    platform: "tiktok",
    format: "video",
    source_snapshot: { saved_from: "plan", suggested_date: "2026-11-24" },
  });
  expect(cardWrites).toEqual([]); // nothing went onto the calendar
});

test("Plan — each idea its own Add; the bulk add never adds one twice (3 Dec)", async ({
  page,
}) => {
  const { added } = await setup(page, { "plan-month": (r) => r.fulfill(json(PLAN)) });
  await open(page, "/calendar?date=2026-12-24");
  await page.getByRole("button", { name: "Plan the next 30 days" }).click();
  const dialog = page.getByRole("dialog", { name: "Plan the next 30 days" });
  await expect(dialog.getByRole("heading", { name: "6 ideas for the next 30 days" })).toBeVisible();
  const first = PLAN.ideas[0].title;
  await dialog.getByRole("button", { name: `Add to idea board: ${first}` }).click();
  await expect(dialog.getByRole("button", { name: "Added · Open" })).toBeVisible();
  await expect.poll(() => added.length).toBe(1);
  // Pressing its Add again isn't possible; the bulk add skips it.
  await dialog.getByRole("button", { name: "Add 6 to idea board" }).click();
  await expect(page.getByText("Added 5 ideas to the board 💡")).toBeVisible();
  await expect(page.getByText(/1 was there already/)).toBeVisible();
  expect(added).toHaveLength(6);
  expect(new Set(added.map((i) => i.note)).size).toBe(6);
});

test("Plan — Blip/Scanning with rotating lines while it plans", async ({ page }, info) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await setup(page, {
    "plan-month": async (r) => {
      await held;
      await r.fulfill(json(PLAN));
    },
  });
  await open(page, "/calendar?date=2026-12-24");
  await page.getByRole("button", { name: "Plan the next 30 days" }).click();
  const dialog = page.getByRole("dialog", { name: "Plan the next 30 days" });
  const line = dialog.getByTestId("plan-loading-line");
  await expect(line).toHaveText("Scanning the events in the next 30 days…");
  if (isPhone(page)) await tapTargetsOk(page);
  await noSidewaysScroll(page);
  await expect(page).toHaveScreenshot(`plan-month-loading-${info.project.name}.png`);
  await expect(line).toHaveText("Checking what’s working for competitors…", { timeout: 4000 });
  await expect(line).toHaveText("Writing ideas…", { timeout: 4000 });
  release();
  await expect(dialog.getByRole("heading", { name: "6 ideas for the next 30 days" })).toBeVisible();
  await expect(line).toHaveCount(0);
});

test("Plan — “Add to calendar as Ideas” plans the ticked ones on Blip’s days", async ({ page }) => {
  const { added, planCalls, cardWrites } = await setup(page, {
    "plan-month": (r) => r.fulfill(json(PLAN)),
  });
  await open(page, "/calendar?date=2026-12-24");
  await page.getByRole("button", { name: "Plan the next 30 days" }).click();
  const dialog = page.getByRole("dialog", { name: "Plan the next 30 days" });
  await expect(dialog.getByRole("heading", { name: "6 ideas for the next 30 days" })).toBeVisible();
  await dialog.getByText("Small steps, big changes").click(); // untick one → 5
  await dialog.getByRole("button", { name: "Add to calendar as Ideas" }).click();
  await expect(page.getByText("Planned 5 ideas as Idea cards")).toBeVisible();

  // Each one: saved as an AI idea first, then plan_idea on its suggested day (person pressed it).
  expect(added).toHaveLength(5);
  expect(added.every((a) => a.kind === "ai" && a.created_by === null)).toBe(true);
  expect(planCalls).toHaveLength(5);
  const planned = PLAN.ideas.filter((i) => i.title !== "Small steps, big changes");
  expect(planCalls.map((c) => c.p_date)).toEqual(planned.map((i) => i.date));
  expect(planCalls[1]).toMatchObject({
    p_date: "2026-11-24",
    p_platform: "tiktok",
    p_format: "video",
    p_title: "Clinician answers: is Dry January worth it?",
  });
  expect(planCalls.map((c) => c.p_idea_id)).toEqual(added.map((a) => a.id));
  expect(cardWrites).toEqual([]); // cards come only from plan_idea
});

const PLAN_IDEA = {
  id: "idea-plan",
  kind: "ai",
  note: "Clinician answers: is Dry January worth it?\nWhy: Q&A videos are Hims’ best TikTok format.",
  image_path: null,
  image_width: null,
  image_height: null,
  link_url: null,
  source_snapshot: { saved_from: "plan", suggested_date: "2026-12-31", reason: "Q&A videos" },
  platform: "tiktok",
  format: "video",
  tags: [],
  planned_card_id: null,
  created_at: "2026-11-16T10:00:00Z",
  created_by: null,
  creator: null,
  planned: null,
};

test("calendar idea panel — suggested day and one-click “Plan on {date}”", async ({
  page,
}, info) => {
  test.skip(isPhone(page), "The idea panel isn't on phones (M07); phones plan from the board.");
  const { planCalls } = await setup(page, {}, { ideas: [PLAN_IDEA] });
  await open(page, "/calendar?date=2026-12-24");
  const panel = page.getByRole("complementary", { name: "Idea board" });
  await expect(panel.getByText("Suggested: Thu 31 Dec · TT Video")).toBeVisible();
  await expect(panel).toHaveScreenshot(`idea-panel-suggested-${info.project.name}.png`);
  await panel.getByRole("button", { name: "Plan on Thu 31 Dec" }).click();
  await expect(page.getByText("Planned for Thu 31 Dec")).toBeVisible();
  expect(planCalls).toEqual([
    {
      p_idea_id: "idea-plan",
      p_date: "2026-12-31",
      p_platform: "tiktok",
      p_format: "video",
      p_title: "Clinician answers: is Dry January worth it?",
    },
  ]);
});

test("Plan for (Batch 5): presets, custom up to 6 weeks, the button follows the range", async ({
  page,
}, info) => {
  const { sent } = await setup(page, { "plan-month": (r) => r.fulfill(json(PLAN)) });
  await open(page, "/calendar?date=2026-12-24");
  await page.getByRole("button", { name: "Plan the next 30 days" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAccessibleName("Plan the next 30 days");
  await expect(dialog.getByRole("radio", { name: "Next 30 days" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await dialog.getByRole("radio", { name: "Rest of this month" }).click();
  await expect(dialog).toHaveAccessibleName("Plan the rest of November");
  await expect.poll(() => sent["plan-month"].length).toBe(2);
  expect(sent["plan-month"][1]).toMatchObject({ from: "2026-11-17", to: "2026-11-30" });
  await dialog.getByRole("radio", { name: "Next month" }).click();
  await expect(dialog).toHaveAccessibleName("Plan December");
  await expect.poll(() => sent["plan-month"].length).toBe(3);
  expect(sent["plan-month"][2]).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
  // Custom: 7 weeks is refused (nothing sent), 6 weeks plans.
  await dialog.getByRole("radio", { name: "Custom" }).click();
  await dialog.getByLabel("From", { exact: true }).fill("2026-12-01");
  await dialog.getByLabel("To", { exact: true }).fill("2027-01-19");
  await expect(dialog.getByText("Up to 6 weeks at a time.")).toBeVisible();
  await dialog.getByLabel("To", { exact: true }).fill("2027-01-11");
  await expect(dialog).toHaveAccessibleName("Plan 1 Dec – 11 Jan");
  if (isPhone(page)) await tapTargetsOk(page);
  await noSidewaysScroll(page);
  await expect(page).toHaveScreenshot(`plan-for-custom-${info.project.name}.png`);
  await dialog
    .getByRole("button", { name: /Back|Close|Calendar/ })
    .first()
    .click();
  // The Calendar button says what was picked.
  await expect(page.getByRole("button", { name: "Plan 1 Dec – 11 Jan" }).first()).toBeVisible();
});

test("Plan for: over 15 ideas come in two batches, the second waits out Groq's minute", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  test.slow();
  let n = 0;
  const { sent } = await setup(page, {
    "plan-month": (r, body) => {
      n++;
      if (n === 3)
        return r.fulfill(json({ error: "rate_limited", retryAfter: 2, scope: "minute" }, 429));
      const from = body.from as string;
      return r.fulfill(
        json({
          ...PLAN,
          ideas: PLAN.ideas.map((i) => ({ ...i, date: from, title: `${i.title} ${n}` })),
        }),
      );
    },
  });
  await open(page, "/calendar?date=2026-12-24");
  await page.getByRole("button", { name: "Plan the next 30 days" }).click();
  const dialog = page.getByRole("dialog", { name: "Plan the next 30 days" });
  await expect(dialog.getByRole("heading", { name: /ideas for the next 30 days/ })).toBeVisible();
  await dialog
    .getByRole("textbox", { name: "Number of ideas" })
    .or(dialog.getByLabel("Number of ideas"))
    .fill("24");
  await expect(dialog.getByText(/writes them in two batches/)).toBeVisible();
  // 3 Dec: a live countdown (ring + seconds) instead of "about N seconds"; then it writes the rest by itself.
  const waiting = dialog.getByTestId("plan-loading-line");
  await expect(waiting).toContainText("Waiting for Groq, then writing the rest…", {
    timeout: 10_000,
  });
  await expect(waiting).toContainText(/[12] s/);
  await expect(dialog.getByRole("heading", { name: "12 ideas for the next 30 days" })).toBeVisible({
    timeout: 15_000,
  });
  const batches = sent["plan-month"].slice(1) as {
    from: string;
    to: string;
    count: number;
    avoid: string[];
  }[];
  expect(batches[0]).toMatchObject({ from: "2026-11-17", to: "2026-12-01", count: 12 });
  expect(batches[1]).toMatchObject({ from: "2026-12-02", to: "2026-12-16", count: 12 });
  expect(batches[2]).toMatchObject({ from: "2026-12-02", count: 12 });
  expect(batches[2].avoid).toContain("New year, no crash diets 2");
});

test("Plan — rate limited", async ({ page }) => {
  await setup(page, {
    "plan-month": (r) => r.fulfill(json({ error: "rate_limited", retryAfter: 60 }, 429)),
  });
  await open(page, "/calendar?date=2026-12-24");
  await page.getByRole("button", { name: "Plan the next 30 days" }).click();
  const dialog = page.getByRole("dialog", { name: "Plan the next 30 days" });
  await expect(
    dialog.getByText("I need a quick breather. Groq asked me to slow down."),
  ).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Add to idea board" })).toBeDisabled();
});

// ───────────────────────────── 09 health check + Suggest hooks

test("card — Save saves first, then shows the health check (09)", async ({ page }, info) => {
  const { cardWrites, sent } = await setup(page, {
    "check-claims": (r) =>
      r.fulfill(
        json({
          status: "flagged",
          issues: [{ quote: "Lose 10 lbs", why: "Promises weight loss." }],
          hash: "abc",
          checkedAt: NOW.toISOString(),
        }),
      ),
  });
  await open(page, "/calendar?date=2026-12-04&card=k2");
  const dialog = page.getByRole("dialog", { name: /Holiday eating/ });
  await dialog.getByRole("textbox", { name: "Hook" }).fill("Lose 10 lbs before the holidays");
  await dialog.getByRole("button", { name: "Save" }).click();

  await expect(dialog.getByText("1 phrase to look at before filming:")).toBeVisible();
  await expect(dialog.getByText("Advisory only. Saving is never blocked.")).toBeVisible();
  expect(cardWrites[0]).toMatchObject({ hook: "Lose 10 lbs before the holidays" }); // saved first
  expect(sent["check-claims"][0]).toMatchObject({
    cardId: "k2",
    hook: "Lose 10 lbs before the holidays",
  });
  await expect(dialog.getByRole("button", { name: "Done" })).toBeVisible();
  await noSidewaysScroll(page);
  await expect(dialog).toHaveScreenshot(`health-check-flagged-${info.project.name}.png`);

  // Editing the text hides the old result and turns the button back into Save.
  await dialog.getByRole("textbox", { name: "Hook" }).fill("Small swaps, no guilt");
  await expect(dialog.getByText("1 phrase to look at before filming:")).toBeHidden();
  await expect(dialog.getByRole("button", { name: "Save" })).toBeVisible();
});

test("card — clear check, and a failed check never blocks saving", async ({ page }) => {
  let calls = 0;
  const { cardWrites } = await setup(page, {
    "check-claims": (r) =>
      ++calls === 1
        ? r.fulfill(json({ error: "rate_limited", retryAfter: 30 }, 429))
        : r.fulfill(json({ status: "clear", issues: [], hash: "x", checkedAt: NOW.toISOString() })),
  });
  await open(page, "/calendar?date=2026-12-04&card=k2");
  const dialog = page.getByRole("dialog", { name: /Holiday eating/ });
  await dialog
    .getByRole("textbox", { name: "Caption" })
    .fill("Eat before you go. Start with protein.");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Couldn’t check this time. The card is saved.")).toBeVisible();
  expect(cardWrites).toHaveLength(1);
  await dialog.getByRole("button", { name: "Check again" }).click();
  await expect(
    dialog.getByText("No health claims found. Supportive tone, no food guilt."),
  ).toBeVisible();
  // Status-only change: saves and closes without another check.
  await dialog.getByRole("radio", { name: "Approved" }).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  expect(calls).toBe(2);
});

test("card — Suggest hooks puts the picked hook in the field", async ({ page }, info) => {
  const { sent } = await setup(page, {
    "suggest-hooks": (r) =>
      r.fulfill(
        json({
          hooks: [
            "What does a clinician eat before a holiday party?",
            "One meal doesn’t undo your progress.",
            "You don’t have to skip the party to stay on track.",
          ],
        }),
      ),
  });
  await open(page, "/calendar?date=2026-12-04&card=k2");
  const dialog = page.getByRole("dialog", { name: /Holiday eating/ });
  await dialog.getByRole("button", { name: "Suggest hooks" }).click();
  await expect(dialog.getByText("Pick a hook")).toBeVisible();
  expect(sent["suggest-hooks"][0]).toMatchObject({
    clientId: "client-1",
    title: "Holiday eating, no guilt",
    platform: "tiktok",
    format: "video",
  });
  if (isPhone(page)) await tapTargetsOk(page);
  // The same view every run: the drawer's content scrolled to the top (the card header sticks).
  await dialog.evaluate((d) =>
    d.querySelectorAll("*").forEach((el) => {
      if (el.scrollTop) el.scrollTop = 0;
    }),
  );
  await expect(dialog).toHaveScreenshot(`suggest-hooks-${info.project.name}.png`);
  await dialog.getByRole("button", { name: "One meal doesn’t undo your progress." }).click();
  await expect(dialog.getByRole("textbox", { name: "Hook" })).toHaveValue(
    "One meal doesn’t undo your progress.",
  );
  await expect(dialog.getByText("Pick a hook")).toBeHidden();
});

test("card — YouTube cards say Title and Description; Blip suggests titles (Slice 18)", async ({
  page,
}) => {
  const { sent } = await setup(
    page,
    {
      "suggest-hooks": (r) =>
        r.fulfill(
          json({
            hooks: [
              "GLP-1 food noise, explained in 60 seconds",
              "What a dietitian eats on a busy Tuesday",
              "Protein on GLP-1s: how much is enough?",
            ],
          }),
        ),
    },
    {
      cards: [
        {
          id: "k-yt",
          date: "2026-12-08",
          title: "Food noise Short",
          platform: "youtube",
          format: "short",
          hook: null,
          caption: null,
          visual_idea: null,
          status: "idea",
          origin: "manual",
          idea_id: null,
          updated_at: "2026-11-17T10:00:00Z",
          compliance_status: null,
          compliance_notes: null,
          creator: { full_name: "Fatima Noor" },
        },
      ],
    },
  );
  await open(page, "/calendar?date=2026-12-08&card=k-yt");
  const dialog = page.getByRole("dialog", { name: /Food noise Short/ });
  // The card's own title is the "Post title"; the video's title and description are fields.
  await expect(dialog.getByRole("textbox", { name: "Post title" })).toHaveValue("Food noise Short");
  await expect(dialog.getByRole("textbox", { name: "Hook" })).toHaveCount(0);
  await expect(dialog.getByRole("textbox", { name: "Description" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Suggest description" })).toBeVisible();
  await dialog.getByRole("button", { name: "Suggest titles" }).click();
  await expect(dialog.getByText("Pick a title")).toBeVisible();
  expect(sent["suggest-hooks"][0]).toMatchObject({ platform: "youtube", format: "short" });
  await dialog.getByRole("button", { name: "GLP-1 food noise, explained in 60 seconds" }).click();
  await expect(dialog.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(
    "GLP-1 food noise, explained in 60 seconds",
  );
});

test("card — Suggest caption: 2 platform-style options, the picked one fills Caption", async ({
  page,
}, info) => {
  const CAPTIONS = [
    "Holiday plates, your way.\nSmall swaps, no guilt.\n\n#holidays #wellness",
    "Party season without the stress 🎉\n\n#telehealth #holidays #wellness",
  ];
  const { sent } = await setup(page, {
    "suggest-caption": (r) => r.fulfill(json({ captions: CAPTIONS })),
  });
  await open(page, "/calendar?date=2026-12-04&card=k2");
  const dialog = page.getByRole("dialog", { name: /Holiday eating/ });
  await dialog.getByRole("button", { name: "Suggest caption" }).click();
  await expect(dialog.getByText("Pick a caption")).toBeVisible();
  expect(sent["suggest-caption"][0]).toMatchObject({
    clientId: "client-1",
    title: "Holiday eating, no guilt",
    hook: "“You don’t have to skip the party to stay on track.”",
    platform: "tiktok",
    format: "video",
  });
  const options = dialog.getByRole("button", { name: /Holiday plates|Party season/ });
  await expect(options).toHaveCount(2);
  if (isPhone(page)) await tapTargetsOk(page);
  // Same scroll position every run (scrollIntoViewIfNeeded lands wherever the panel already was: flaky).
  await dialog
    .getByText("Pick a caption")
    .evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
  await page.mouse.move(0, 0); // no hover border on whatever is now under the pointer
  await expect(dialog).toHaveScreenshot(`suggest-caption-${info.project.name}.png`);
  await options.first().click();
  await expect(dialog.getByRole("textbox", { name: "Caption" })).toHaveValue(CAPTIONS[0]);
  await expect(dialog.getByText("Pick a caption")).toHaveCount(0);
  // A picked suggestion is an unsaved change: Save is highlighted and closing asks first.
  await expect(dialog.getByRole("button", { name: "Save (unsaved changes)" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Discard changes?" })).toBeVisible();
});

test("card — Suggest caption needs a title or hook first", async ({ page }) => {
  await setup(page);
  await open(page, "/calendar?date=2026-12-04&card=k2");
  const dialog = page.getByRole("dialog", { name: /Holiday eating/ });
  await dialog.getByRole("textbox", { name: "Title" }).fill("");
  await dialog.getByRole("textbox", { name: "Hook" }).fill("");
  await expect(dialog.getByRole("button", { name: "Suggest caption" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
});

test("Ask Blip — follow-up chips come from the answer; history grows (Smart Blip round 1)", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  const { sent } = await setup(page, {
    "ask-blip": async (r) =>
      r.fulfill(
        json({
          ...ANSWER,
          followUps: ["Who grew fastest since the last pull?", "What about Ro on TikTok?"],
        }),
      ),
  });
  await open(page, "/overview");
  const dialog = await openAskBlip(page);
  await dialog.getByRole("button", { name: "What changed since the last pull?" }).click();
  await idle(dialog);
  // The starters make way for this answer's own follow-ups.
  await expect(
    dialog.getByRole("button", { name: "Who grew fastest since the last pull?" }),
  ).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Give me 3 post ideas for OBU" })).toHaveCount(0);
  // Tapping one asks it, with the earlier turn as memory.
  await dialog.getByRole("button", { name: "What about Ro on TikTok?" }).click();
  await idle(dialog);
  const last = sent["ask-blip"].at(-1) as unknown as { question: string; history: { q: string }[] };
  expect(last.question).toBe("What about Ro on TikTok?");
  expect(last.history.map((t) => t.q)).toEqual(["What changed since the last pull?"]);
});

test("Ask Blip round 2 — a general answer ties back and says it may be out of date", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  await setup(page, {
    "ask-blip": (r) =>
      r.fulfill(
        json({
          type: "chat",
          message: "A carousel is a post with several swipeable images or videos.",
          tieBack: "In this pull, Hims’ carousels average 2.1K likes.",
          mayBeOutdated: true,
        }),
      ),
  });
  await open(page, "/overview");
  const dialog = await openAskBlip(page);
  await dialog
    .getByRole("textbox", { name: "Ask Blip a question" })
    .fill("What exactly is a carousel post on Instagram?");
  await page.keyboard.press("Enter");
  await idle(dialog);
  await expect(said(dialog, "In this pull, Hims’ carousels average 2.1K likes.")).toBeVisible();
  await expect(said(dialog, /I may be out of date on this/)).toBeVisible();
});

test("Ask Blip round 2 — Plan it and Draft caption on an answer", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  const { added } = await setup(page, {
    "ask-blip": (r) => r.fulfill(json(ANSWER)),
    "suggest-caption": (r) =>
      r.fulfill(
        json({
          captions: [
            "Got a question? Our clinicians answer in 30 seconds.",
            "Your questions, answered.",
          ],
        }),
      ),
  });
  await open(page, "/overview");
  const dialog = await openAskBlip(page);
  await dialog.getByRole("button", { name: "Give me 3 post ideas for OBU" }).click();
  await idle(dialog);
  // Draft caption: two options to copy, nothing saved or posted.
  await dialog.getByRole("button", { name: "Draft caption" }).click();
  const drafts = dialog.getByLabel("Caption drafts");
  await expect(
    drafts.getByText("Got a question? Our clinicians answer in 30 seconds."),
  ).toBeVisible();
  await expect(drafts.getByRole("button", { name: "Copy" })).toHaveCount(2);
  expect(added).toHaveLength(0);
  // Plan it: the idea goes on the board, then it opens there with Plan it open (a person picks the day).
  await dialog.getByRole("button", { name: "Plan it" }).click();
  await expect.poll(() => added.length).toBe(1);
  await expect(page).toHaveURL(/\/ideas\?idea=.*&plan=1/);
});

test("Ask Blip — first pull: no “what changed” chip; asking it gets the first-pull line", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  const { sent } = await setup(page, {});
  await page.route("**/rest/v1/pulls**", (r) =>
    r.fulfill(json(r.request().url().includes("status=eq.running") ? null : [LATEST])),
  );
  await open(page, "/overview");
  const dialog = await openAskBlip(page);
  await expect(dialog.getByRole("button", { name: "Give me 3 post ideas for OBU" })).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "What changed since the last pull?" }),
  ).toHaveCount(0);
  await dialog
    .getByRole("textbox", { name: "Ask Blip a question" })
    .fill("What changed since last time?");
  await page.keyboard.press("Enter");
  await idle(dialog);
  await expect(
    said(
      dialog,
      "This is the first pull, so there’s nothing to compare yet. The next Refresh will show what changed.",
    ),
  ).toBeVisible();
  expect(sent["ask-blip"] ?? []).toHaveLength(0); // answered in code, no tokens
});

test("Plan — how many ideas: suggested from competitors, 15 asks again (round 3)", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop-1440", "behaviour check, once");
  const { sent } = await setup(page, { "plan-month": (r) => r.fulfill(json(PLAN)) });
  await open(page, "/calendar?date=2026-12-24");
  await page.getByRole("button", { name: "Plan the next 30 days" }).click();
  const dialog = page.getByRole("dialog", { name: "Plan the next 30 days" });
  await expect(dialog.getByRole("heading", { name: "6 ideas for the next 30 days" })).toBeVisible();
  const first = sent["plan-month"][0] as { count: number; platforms: string[] };
  expect(first.count).toBe(6); // the fixture's competitors post about 1.5 times a week
  expect(first.platforms.length).toBeGreaterThan(0);
  await expect(
    dialog.getByText(
      /Suggested 6: competitors post about 1.5 times a week on your platforms, over 30 days/,
    ),
  ).toBeVisible();
  // Batch 5: a stepper, 3–30; taps are collected, then Blip is asked once.
  await dialog.getByRole("button", { name: "More ideas" }).click();
  await dialog.getByRole("button", { name: "More ideas" }).click();
  await expect(dialog.getByLabel("Number of ideas")).toHaveValue("8");
  await expect.poll(() => sent["plan-month"].length).toBe(2);
  expect((sent["plan-month"][1] as { count: number }).count).toBe(8);
});

test("Ask Blip — an answer the pull can't back is flagged, with nothing to save (audit 1 Dec, #14)", async ({
  page,
}) => {
  await setup(page, {
    "ask-blip": (r) => r.fulfill(json({ ...ANSWER, inData: false, sources: [] })),
  });
  await open(page, "/overview");
  const dialog = await openAskBlip(page);
  await dialog.getByRole("button", { name: "Give me 3 post ideas for OBU" }).click();
  await expect(dialog.getByText("Not in this pull.")).toBeVisible({ timeout: 15_000 });
  await expect(dialog.getByRole("button", { name: "Add idea to board" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Plan it" })).toHaveCount(0);
});

test("Ask Blip — Groq's daily limit says so (not “a minute”), with Try again (audit 1 Dec, #16)", async ({
  page,
}) => {
  let calls = 0;
  await setup(page, {
    "ask-blip": (r) => {
      calls++;
      return calls === 1
        ? r.fulfill(json({ error: "rate_limited", retryAfter: 7200, scope: "day" }, 429))
        : r.fulfill(json(ANSWER));
    },
  });
  await open(page, "/overview");
  const dialog = await openAskBlip(page);
  await dialog.getByRole("button", { name: "Give me 3 post ideas for OBU" }).click();
  // No 30-second breather for a daily limit: the message comes at once.
  await expect(
    dialog.getByText("I’ve used today’s free Groq allowance. It comes back in about 2 hours", {
      exact: false,
    }),
  ).toBeVisible({ timeout: 5_000 });
  expect(calls).toBe(1);
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(dialog.getByText(ANSWER.lead)).toBeVisible({ timeout: 15_000 });
});

test("B5: Plan works without a saved pull, from the brand's pillars and dates", async ({
  page,
}) => {
  const { sent } = await setup(page, {
    "plan-month": (r) =>
      r.fulfill(
        json({
          ...PLAN,
          ideas: PLAN.ideas.map((i) => ({
            ...i,
            reason: "Based on the Myth-busting pillar and New Year.",
            sources: [],
          })),
          facts: {
            events: 3,
            bestFormat: null,
            bestTime: null,
            boardIdeas: 0,
            basis: "brand",
            pillars: 4,
          },
        }),
      ),
  });
  // No pull at all: an empty list (registered last, so it wins over setup's).
  await page.route("**/rest/v1/pulls**", (r) =>
    r.fulfill(json(r.request().url().includes("status=eq.running") ? null : [])),
  );
  await open(page, "/calendar?date=2026-12-24");
  await page.getByRole("button", { name: "Plan the next 30 days" }).click();
  const dialog = page.getByRole("dialog", { name: "Plan the next 30 days" });
  await expect(dialog.getByRole("heading", { name: "6 ideas for the next 30 days" })).toBeVisible();
  await expect(dialog.getByText("Based on OBU Health’s pillars and dates")).toBeVisible();
  await expect(dialog.getByText(/^\d+ events? in the next 30 days$/)).toBeVisible();
  await expect(dialog.getByText(/I need a saved pull/)).toBeHidden();
  await expect(
    dialog.getByText("Based on the Myth-busting pillar and New Year.").first(),
  ).toBeVisible();
  expect(sent["plan-month"]).toHaveLength(1);
});
