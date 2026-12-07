import { expect, test, type Page, type Route } from "@playwright/test";
import { unzipSync } from "fflate";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PDFDocument } from "pdf-lib";
import { textHash } from "../supabase/functions/_shared/ai-logic";
import { visualDraft } from "../supabase/functions/_shared/visual-check-logic";
import { appUrl, noSidewaysScroll, ready, signInAs, stubSupabase, tapTargetsOk } from "./helpers";

/*
 * Studio S2 (19b, 19i, 09, 19h, M28a–c) and Design with Blip (19m, 19n, M28d): Blip's start, a conversation
 * (design-chat stubbed: options, a change, Undo, the per-minute wait), making a post from a calendar card (one
 * make-options call, stubbed), the maker (option pick, edit, auto-save), Versions and Restore, Attach to card,
 * then the card's Visual block on the calendar. In-memory `visuals`, `visual_versions` and `calendar_cards`;
 * nothing reaches Supabase or Groq.
 */
const ICON = fileURLToPath(new URL("../public/icon-192.png", import.meta.url));
/** Chat ids as the database makes them (uuids: "Back to chat" only follows a real id). */
const CHAT_ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
const NOW = new Date("2026-12-02T10:00:00Z"); // Wed 2 Dec 2026
const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

const at = { by: "00000000-0000-4000-8000-000000000001", at: "2026-11-26T10:00:00Z" };
const BRAND = {
  client_id: "client-1",
  status: "ready",
  source: "manual",
  starter_look: null,
  palette: [
    { role: "text", hex: "#0B0B0C" },
    { role: "bg", hex: "#F4F1EA" },
    { role: "primary", hex: "#9DB0A0" },
    { role: "accent", hex: "#F2684F" },
  ],
  fonts: {
    heading: { family: "Fraunces", weight: 500 },
    body: { family: "Inter Tight", weight: 400 },
  },
  voice: {
    description: "Warm and straight-talking.",
    traits: ["Warm"],
    use: ["plan"],
    avoid: ["miracle"],
    sample: "You need a plan that works with your body.",
  },
  pillars: [{ id: "myth-busting", name: "Myth-busting", description: "GLP-1 myths." }],
  confirmed: { look: at, voice: at, pillars: at },
  updated_at: "2026-11-26T10:00:00Z",
};

type Card = Record<string, unknown> & { id: string; date: string };
const card = (id: string, date: string, title: string, extra: Partial<Card> = {}): Card => ({
  id,
  date,
  title,
  platform: "instagram",
  format: "carousel",
  hook: null,
  caption: "Three myths about GLP-1, cleared up by our clinicians.",
  visual_idea: null,
  status: "drafting",
  origin: "manual",
  idea_id: null,
  updated_at: "2026-11-30T09:00:00Z",
  compliance_status: null,
  compliance_notes: null,
  creator: { full_name: "Fatima Noor" },
  ...extra,
});

const TEXT = {
  pillar: "Myth-busting",
  headlines: [
    "Myth vs fact: GLP-1 is a shortcut",
    "Is GLP-1 a shortcut?",
    "GLP-1, explained",
    "What GLP-1 really does",
  ],
  small: "Swipe",
  label: "Myth",
  number: null,
  points: ["It’s a medical treatment.", "You still build habits.", "A clinician guides you."],
};

type Visual = Record<string, unknown> & {
  id: string;
  spec: unknown;
  card_id: string | null;
  origin_card_id?: string | null;
};
type Version = {
  id: number;
  spec: unknown;
  reason: string;
  note: string | null;
  created_at: string;
  updated_at: string;
  actor: { full_name: string };
};

async function setup(page: Page) {
  const cards = [
    card("k1", "2026-12-03", "Myth vs fact: GLP-1 is a shortcut"),
    card("k2", "2026-12-04", "Holiday eating, no guilt", { platform: "tiktok", format: "video" }),
  ];
  const visuals: Visual[] = [];
  const versions: Version[] = [];
  const saves: { reason: string; note: string; card_id?: string }[] = [];
  let optionsCalls = 0;

  await page.clock.setFixedTime(NOW);
  await stubSupabase(page);
  await signInAs(page);
  await page.route("**/rest/v1/brands**", (r) => r.fulfill(json([BRAND])));

  await page.route("**/rest/v1/calendar_cards**", (r: Route) => {
    const url = new URL(r.request().url());
    const id = url.searchParams.get("id")?.replace("eq.", "");
    const single = (r.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
    if (id) {
      const found = cards.filter((c) => c.id === id);
      return r.fulfill(json(single ? (found[0] ?? null) : found));
    }
    return r.fulfill(json(cards));
  });
  await page.route("**/rest/v1/holiday_cache**", (r) => r.fulfill(json([])));
  await page.route("**/functions/v1/holidays**", (r) =>
    r.fulfill(json({ year: 2026, data: [], fetchedAt: NOW.toISOString(), stale: false })),
  );

  const version = (v: Visual, reason: string, note: string | null) => {
    const last = versions[versions.length - 1];
    const stamp = new Date(NOW.getTime() + versions.length * 60_000).toISOString();
    if (reason === "edit" && last?.reason === "edit") {
      Object.assign(last, { spec: v.spec, note, updated_at: stamp });
      return;
    }
    versions.push({
      id: versions.length + 1,
      spec: v.spec,
      reason,
      note,
      created_at: stamp,
      updated_at: stamp,
      actor: { full_name: "Fatima Noor" },
    });
  };

  await page.route("**/rest/v1/visuals**", async (r: Route) => {
    const req = r.request();
    const url = new URL(req.url());
    const p = (k: string) => url.searchParams.get(k);
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const withCard = (v: Visual) => ({
      ...v,
      card: v.card_id ? { date: cards.find((c) => c.id === v.card_id)?.date } : null,
    });
    if (req.method() === "GET") {
      let list = visuals.map(withCard);
      if (p("id")) list = list.filter((v) => v.id === p("id")!.slice(3));
      if (p("parent_id"))
        list = list.filter((v) => (v as Visual).parent_id === p("parent_id")!.slice(3));
      if (p("origin_card_id"))
        list = list.filter((v) => v.origin_card_id === p("origin_card_id")!.slice(3));
      if (p("card_id")) {
        const ids = p("card_id")!
          .replace(/^in\.\(|\)$/g, "")
          .split(",");
        list = list.filter((v) => v.card_id && ids.includes(v.card_id));
      }
      return r.fulfill(json(single ? (list[0] ?? null) : list));
    }
    const body = req.postDataJSON() as Record<string, unknown>;
    if (req.method() === "POST") {
      const row: Visual = {
        ...(body as Visual),
        id: `v-${visuals.length + 1}`,
        card_id: null,
        status: "draft",
        attached_at: null,
        created_at: NOW.toISOString(),
        updated_at: NOW.toISOString(),
      };
      visuals.push(row);
      version(row, "create", String(body.change_note));
      return r.fulfill(json(single ? withCard(row) : [withCard(row)], 201));
    }
    if (req.method() === "PATCH") {
      const row = visuals.find((v) => v.id === p("id")!.slice(3))!;
      Object.assign(row, body);
      saves.push({
        reason: String(body.change_reason),
        note: String(body.change_note),
        card_id: body.card_id as string | undefined,
      });
      version(row, String(body.change_reason), String(body.change_note));
      return r.fulfill(json(single ? withCard(row) : [withCard(row)]));
    }
    return r.fallback();
  });
  await page.route("**/rest/v1/visual_versions**", (r) => r.fulfill(json([...versions].reverse())));

  // Design with Blip (2 Dec): chats, messages, today's scenes, and design-chat answering from a queue.
  const chats: Record<string, unknown>[] = [];
  const messages: Record<string, unknown>[] = [];
  const turns: { body: Record<string, unknown>; status: number }[] = [];
  const answers: { status?: number; body?: Record<string, unknown>; delay?: number }[] = [];
  await page.route("**/rest/v1/studio_chats**", (r: Route) => {
    const req = r.request();
    const url = new URL(req.url());
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const id = url.searchParams.get("id")?.slice(3);
    if (req.method() === "PATCH") {
      Object.assign(chats.find((c) => c.id === id) ?? {}, req.postDataJSON());
      return r.fulfill({ status: 204, body: "" });
    }
    if (req.method() === "DELETE") {
      chats.splice(
        chats.findIndex((c) => c.id === id),
        1,
      );
      return r.fulfill({ status: 204, body: "" });
    }
    const list = id ? chats.filter((c) => c.id === id) : chats;
    return r.fulfill(json(single ? (list[0] ?? null) : list));
  });
  await page.route("**/rest/v1/studio_messages**", (r: Route) => {
    const chat = new URL(r.request().url()).searchParams.get("chat_id")?.slice(3);
    return r.fulfill(json(messages.filter((m) => m.chat_id === chat)));
  });
  await page.route("**/rest/v1/usage_events**", (r) => r.fulfill(json([{ units: 173 * 12 }])));
  await page.route("**/functions/v1/design-chat", async (r) => {
    const body = r.request().postDataJSON() as Record<string, unknown>;
    const a = answers.shift() ?? {};
    if (a.delay) await new Promise((done) => setTimeout(done, a.delay));
    turns.push({ body, status: a.status ?? 200 });
    if (a.status && a.status !== 200) return r.fulfill(json(a.body ?? {}, a.status));
    let chatId = body.chatId as string | undefined;
    if (!chatId) {
      chatId = CHAT_ID(chats.length + 1);
      chats.unshift({
        id: chatId,
        client_id: "client-1",
        title: String(body.message).slice(0, 60),
        platform: body.platform,
        size: body.size,
        visual_id: null,
        created_at: NOW.toISOString(),
        updated_at: NOW.toISOString(),
      });
    }
    const stamp = new Date(NOW.getTime() + messages.length * 1000).toISOString();
    const user = {
      id: `m-${messages.length + 1}`,
      chat_id: chatId,
      role: "user",
      body: body.message,
      chips: null,
      options: null,
      change: null,
      visual_id: null,
      before: null,
      scene: null,
      photo: null,
      created_at: stamp,
    };
    const blip = {
      id: `m-${messages.length + 2}`,
      chat_id: chatId,
      role: "blip",
      chips: null,
      options: null,
      change: null,
      visual_id: null,
      before: null,
      scene: null,
      photo: null,
      created_at: stamp,
      ...a.body,
    };
    messages.push(user, blip);
    return r.fulfill(json({ chatId, user, blip, scenesLeft: 44 }));
  });
  await page.route("**/functions/v1/make-options**", (r) => {
    optionsCalls++;
    return r.fulfill(json({ text: TEXT }));
  });
  // Cards: the claims check. Studio posts (S3, { visualId }): both checks clear, for the post's current words.
  await page.route("**/functions/v1/check-claims**", (r) => {
    const body = r.request().postDataJSON() as { visualId?: string };
    const v = visuals.find((x) => x.id === body.visualId) as Record<string, unknown> | undefined;
    if (!v)
      return r.fulfill(
        json({ status: "clear", issues: [], hash: "x", checkedAt: NOW.toISOString() }),
      );
    const card = cards.find((c) => c.id === (v.card_id ?? v.origin_card_id));
    const result = {
      v: 1,
      hash: textHash(visualDraft(v.spec as never, card?.caption as string | null | undefined)),
      voiceSet: true,
      voice: { status: "ok", issues: [] },
      health: true,
      claims: { status: "clear", issues: [] },
      checkedAt: NOW.toISOString(),
    };
    v.checks = result;
    return r.fulfill(json(result));
  });
  return {
    saves,
    visuals,
    cards,
    optionsCalls: () => optionsCalls,
    chats,
    messages,
    turns,
    answers,
  };
}

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('[role="img"][aria-busy="true"]')).toHaveCount(0, { timeout: 10_000 });
}

// ───────────────────────────────────────────── Design with Blip (19m / 19n / M28d)

const draft = (
  layout: string,
  style: string,
  headline: string,
  extra: Record<string, unknown> = {},
) => ({
  style,
  bg: null,
  slides: [
    {
      layout,
      headline,
      small: "Black Friday",
      number: "",
      items: [],
      fact: "",
      big: false,
      photo: null,
      ...extra,
    },
  ],
});
const OPTIONS = [
  draft("number", "dark", "Off every plan this week", { number: "40%" }),
  draft("cover", "light", "Black Friday at OBU"),
  draft("quote", "brand", "Black Friday is only for gadgets", {
    small: "Myth",
    fact: "Your plan is 40% off this week too.",
  }),
  draft("cover", "light", "Your plan, for less"),
];

test("19m Studio opens as a conversation: greeting, composer, smart starts, recent", async ({
  page,
}, info) => {
  const s = await setup(page);
  s.chats.push({
    id: "chat-old",
    client_id: "client-1",
    title: "Holiday eating, no guilt",
    platform: "instagram",
    size: "4:5",
    visual_id: null,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
  });
  await ready(page, "/studio");
  await expect(
    page.getByRole("heading", { name: /What are we making for OBU Health today\?/ }),
  ).toBeVisible();
  await expect(page.getByRole("form", { name: "Message Blip" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Photo" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Instagram · 4:5" })).toBeVisible();
  await expect(page.getByRole("button", { name: "From a card" })).toBeVisible();
  const starts = page.getByRole("list", { name: "Smart starts" });
  await expect(starts.getByRole("button", { name: /2 cards need visuals/ })).toContainText(
    "Thu 3 Dec · Myth vs fact: GLP-1 is a shortcut, and 1 more",
  );
  // 12 scenes made today (stub): 10,000 − 2,076 units → 45 left.
  await expect(page.getByText(/Scenes today 45 left/)).toBeVisible();
  await expect(page.getByRole("link", { name: /Holiday eating, no guilt/ })).toBeVisible();
  // 4 Dec: Recent chats have the same ⋯ menu (Rename, Delete), always visible.
  await expect(
    page.getByRole("button", { name: "Actions for Holiday eating, no guilt" }),
  ).toBeVisible();
  await noSidewaysScroll(page);
  if (isPhone(page)) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`studio-blip-start-${info.project.name}.png`, {
    fullPage: true,
  });
});

test("19n / M28d a conversation: options, a change with a flag, Undo, a per-minute wait", async ({
  page,
}, info) => {
  const s = await setup(page);
  const phone = (page.viewportSize()?.width ?? 0) < 1200;
  // Phones / tablets: the canvas is a drawer ("‹ Chat" on phones, ✕ on tablets).
  const closeCanvas = async () => {
    await page.getByRole("button", { name: isPhone(page) ? "Chat" : "Close", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
  };
  await ready(page, "/studio");
  s.answers.push({
    delay: 1200,
    body: {
      body: "Here are 4 directions in OBU’s colours. I’d go with the first: one big number reads fastest.",
      chips: ["Use this one", "More like the first", "Try a photo"],
      options: OPTIONS,
    },
  });
  await page
    .getByRole("textbox", { name: "Message Blip" })
    .fill("Black Friday post, big 40% off, keep it calm");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  // Live test (2 Dec): straight into the chat: the message, Blip thinking, 4 skeleton cards; then the
  // chat's own address (no grey flash).
  await expect(page).toHaveURL(/\/studio\/chat\/new$/);
  await expect(page.getByText("Black Friday post, big 40% off, keep it calm")).toBeVisible();
  await expect(page.getByText("Designing 4 options…")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/studio/chat/${CHAT_ID(1)}$`));
  expect(s.turns[0].body).toMatchObject({
    clientId: "client-1",
    message: "Black Friday post, big 40% off, keep it calm",
    size: "4:5",
    platform: "instagram",
  });
  await expect(page.getByText(/Here are 4 directions/)).toBeVisible();
  const options = page.getByRole("list", { name: "Options" });
  await expect(options.getByRole("button")).toHaveCount(4);
  // Option 1 becomes the post (version 1); the chat remembers it.
  await expect.poll(() => s.visuals.length).toBe(1);
  // Private chats (3 Dec): made in a chat, only its maker sees it until it's attached or sent.
  expect(s.visuals[0]).toMatchObject({ shared: false });
  await expect.poll(() => s.chats[0].visual_id).toBe("v-1");
  if (isPhone(page)) {
    // M28d: full-screen chat, options swipe sideways.
    await settle(page);
    await expect(page).toHaveScreenshot(`studio-blip-thread-${info.project.name}.png`);
  }
  if (phone) {
    await options.getByRole("button").first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
  }
  await settle(page);
  await expect(page.getByText(/Option 1 · Version \d/)).toBeVisible();
  await expect(page.getByText("Text is easy to read")).toBeVisible();
  await expect(page.getByRole("button", { name: "Attach to a card" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit by hand" })).toHaveAttribute(
    "href",
    new RegExp(`/studio/v-1\\?chat=${CHAT_ID(1)}$`),
  );
  await noSidewaysScroll(page);
  if (phone && isPhone(page)) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`studio-blip-chat-${info.project.name}.png`);
  // 19g: Download from the canvas: one post → one PNG.
  await page.getByRole("button", { name: "Download", exact: true }).click();
  const dl = page.getByRole("dialog", { name: "Download" });
  await expect(dl.getByRole("radio", { name: /^PNG/ })).toBeChecked();
  await dl.getByRole("button", { name: "Cancel" }).click();
  await expect(dl).toHaveCount(0);
  if (phone) await closeCanvas();

  // A change: first Groq's per-minute limit (waits, then sends again by itself), then the new version.
  s.answers.push({ status: 429, body: { error: "rate_limited", retryAfter: 3 } });
  s.answers.push({
    body: {
      body: "Bigger headline on a purple background.",
      chips: ["Warmer", "Try a photo"],
      change: draft("number", "brand", "Off every plan this week", { number: "40%", big: true }),
      visual_id: "v-1",
      before: s.visuals[0].spec,
    },
  });
  s.answers[1].body!.change = { ...(s.answers[1].body!.change as object), bg: "#3D2A6B" };
  await page
    .getByRole("textbox", { name: "Message Blip" })
    .fill("bigger headline, purple background");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText(/Blip needs a moment \(Groq’s per-minute limit\)/)).toBeVisible();
  await expect(page.getByText("Bigger headline on a purple background.")).toBeVisible({
    timeout: 10_000,
  });
  expect(s.turns.map((t) => t.status)).toEqual([200, 429, 200]);
  expect(s.turns[2].body).toMatchObject({ chatId: CHAT_ID(1), open: { visualId: "v-1" } });
  await expect
    .poll(() => s.saves.at(-1))
    .toMatchObject({ reason: "blip", note: "bigger headline, purple background" });
  if (phone) await page.getByRole("button", { name: "See the post" }).click();
  await expect(page.getByText("Not a brand colour (#3D2A6B)")).toBeVisible();
  if (phone) await closeCanvas();

  // Undo puts the post back as it was (a new version: nothing is lost).
  await page.getByRole("button", { name: "Undo" }).click();
  await expect
    .poll(() => s.saves.at(-1))
    .toMatchObject({ reason: "restore", note: "undid “bigger headline, purple background”" });
  await expect(page.getByText("The post is back as it was.")).toBeVisible();
});

const slide = (layout: string, headline: string, small = "") => ({
  layout,
  headline,
  small,
  number: "",
  items: [],
  fact: "",
  big: false,
  photo: null,
});
const TIPS = ["Listen every day", "Speak from day one", "Learn words in phrases"];
const carousel = (style: string, cover: string, tips = TIPS) => ({
  style,
  bg: null,
  slides: [
    slide("cover", cover, "Swipe"),
    ...tips.map((t) => slide("point", t)),
    slide("cover", "Save this for later"),
  ],
});

test("live test (3 Dec): a carousel request makes 2 real carousels; strip, swipe, a slide edit, ZIP", async ({
  page,
}, info) => {
  const s = await setup(page);
  const phone = (page.viewportSize()?.width ?? 0) < 1200;
  await ready(page, "/studio");
  s.answers.push({
    delay: 800,
    body: {
      body: "Two carousels: a cover, one tip per slide and a save prompt at the end.",
      chips: ["Another option", "Use this one"],
      options: [
        carousel("dark", "3 tips for learning Spanish"),
        carousel("light", "Learn Spanish, one habit at a time"),
      ],
    },
  });
  await page
    .getByRole("textbox", { name: "Message Blip" })
    .fill("A carousel with 3 tips for learning Spanish");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Designing 2 carousels…")).toBeVisible();
  const options = page.getByRole("list", { name: "Options" });
  await expect(options.getByRole("button")).toHaveCount(2);
  await expect(options.getByRole("button").first()).toHaveAccessibleName(
    "Option 1: 3 tips for learning Spanish, 5 slides",
  );
  await expect(options.getByText("5 slides")).toHaveCount(2);
  await expect.poll(() => s.visuals[0]?.format).toBe("carousel");

  // The canvas: the slides, a strip and arrows.
  if (phone) await options.getByRole("button").first().click();
  await settle(page);
  const strip = page.getByRole("list", { name: "Slides" });
  await expect(strip.getByRole("button")).toHaveCount(5);
  await expect(strip.getByRole("button", { name: /^Slide 1:/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await page.getByRole("button", { name: "Next slide" }).click();
  await expect(page.getByText("2 / 5")).toBeVisible();
  await strip.getByRole("button", { name: /^Slide 5:/ }).click();
  await expect(page.getByText("5 / 5")).toBeVisible();
  if (isPhone(page)) {
    // Swipe right → back one slide.
    const post = page.getByRole("dialog").locator("div.touch-pan-y").first();
    const box = (await post.boundingBox())!;
    await post.dispatchEvent("touchstart", {
      touches: [{ identifier: 1, clientX: box.x + 40, clientY: box.y + 100 }],
      changedTouches: [{ identifier: 1, clientX: box.x + 40, clientY: box.y + 100 }],
    });
    await post.dispatchEvent("touchend", {
      touches: [],
      changedTouches: [{ identifier: 1, clientX: box.x + 260, clientY: box.y + 100 }],
    });
    await expect(page.getByText("4 / 5")).toBeVisible();
    await strip.getByRole("button", { name: /^Slide 2:/ }).click();
  }
  await noSidewaysScroll(page);
  if (isPhone(page)) await tapTargetsOk(page);
  // Clicking a slide in the strip focuses it, which scrolls the panel holding the post (at tablet it isn't
  // inside the dialog): scroll every box above the strip back to the top before the screenshot.
  await strip.evaluate((list) => {
    for (let el = list.parentElement; el; el = el.parentElement) el.scrollTop = 0;
  });
  await expect(page).toHaveScreenshot(`studio-carousel-${info.project.name}.png`);

  // Download offers the ZIP and the PDF.
  await page.getByRole("button", { name: "Download", exact: true }).click();
  const dl = page.getByRole("dialog", { name: "Download" });
  await expect(dl.getByRole("radio", { name: /ZIP of PNGs/ })).toBeChecked();
  await expect(dl.getByText("5 slides, 1080 × 1350, for Instagram")).toBeVisible();
  await expect(dl.getByRole("radio", { name: /^PDF/ })).toBeVisible();
  await dl.getByRole("button", { name: "Cancel" }).click();
  await expect(dl).toHaveCount(0);
  if (phone) {
    await page.getByRole("button", { name: isPhone(page) ? "Chat" : "Close", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
  }

  // "Make slide 2 shorter": the open carousel goes with it, and the change is saved.
  s.answers.push({
    body: {
      body: "Slide 2 is shorter now.",
      chips: [],
      change: carousel("dark", "3 tips for learning Spanish", ["Listen daily", ...TIPS.slice(1)]),
      visual_id: "v-1",
      before: s.visuals[0].spec,
    },
  });
  await page.getByRole("textbox", { name: "Message Blip" }).fill("make slide 2 shorter");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Slide 2 is shorter now.")).toBeVisible();
  expect(s.turns.at(-1)?.body).toMatchObject({ open: { visualId: "v-1" } });
  expect((s.turns.at(-1)?.body.open as { spec: { slides: unknown[] } }).spec.slides).toHaveLength(
    5,
  );
  await expect.poll(() => s.saves.at(-1)?.reason).toBe("blip");
  await expect
    .poll(() => (s.visuals[0].spec as { slides: { headline: string }[] }).slides[1].headline)
    .toBe("Listen daily");
});

test("live-test fixes: every photo and scene, upload, readable picker, inspiration, Back to chat", async ({
  page,
}) => {
  const s = await setup(page);
  const asset = (i: number, kind: "photo" | "scene") => ({
    id: `${kind}-${i}`,
    kind,
    source: kind === "scene" ? "ai" : "upload",
    bucket: "brand-assets",
    path: `client-1/${kind}-${i}.jpg`,
    width: 400,
    height: 400,
    alt: null,
    created_at: `2026-12-0${(i % 2) + 1}T10:00:00Z`,
  });
  await page.route("**/rest/v1/brand_assets**", (r) =>
    r.fulfill(
      json([
        ...Array.from({ length: 12 }, (_, i) => asset(i, "photo")),
        asset(1, "scene"),
        asset(2, "scene"),
      ]),
    ),
  );
  await page.route("**/storage/v1/object/sign/brand-assets**", (r) => {
    const { paths } = (r.request().postDataJSON() ?? { paths: [] }) as { paths: string[] };
    return r.fulfill(
      json(
        paths.map((p) => ({
          path: p,
          signedURL: `/object/sign/brand-assets/${p}?t=1`,
          error: null,
        })),
      ),
    );
  });
  await ready(page, "/studio");

  // 2) every brand photo and every scene, and Upload from computer.
  await page.getByRole("button", { name: "Photo", exact: true }).click();
  const photos = page.getByRole("dialog", { name: "Add a photo" });
  await expect(photos.getByRole("list", { name: "Brand photo" }).getByRole("button")).toHaveCount(
    12,
  );
  await expect(photos.getByRole("list", { name: "Scene" }).getByRole("button")).toHaveCount(2);
  await expect(photos.getByRole("button", { name: "Upload from computer" })).toBeVisible();
  // 1) an inspiration image (it's shrunk in the browser and sent with the message, never uploaded).
  await photos.locator('input[type="file"]').nth(1).setInputFiles(ICON);
  await expect(page.getByRole("img", { name: "Inspiration image" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message Blip" })).toHaveValue(
    "Redesign this in our brand",
  );

  // 3) the selected platform and size read: ink with white words.
  await page.getByRole("button", { name: /Instagram · 4:5/ }).click();
  const picker = page.getByRole("dialog", { name: "Platform and size" });
  const selected = picker.getByRole("button", { name: "Instagram", pressed: true });
  const colours = await selected.evaluate((el) => {
    const cs = getComputedStyle(el);
    return [cs.color, cs.backgroundColor];
  });
  expect(colours).toEqual(["rgb(255, 255, 255)", "rgb(11, 11, 12)"]);
  await picker.getByRole("button", { name: "Done" }).click();
  await expect(picker).toBeHidden();

  s.answers.push({ body: { body: "Here it is in OBU’s colours.", options: OPTIONS } });
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/studio/chat/${CHAT_ID(1)}$`));
  expect(String(s.turns[0].body.inspiration)).toMatch(/^data:image\/jpeg;base64,/);
  await expect.poll(() => s.visuals.length).toBe(1);

  // 7) Edit by hand from the chat: ‹ Chat (4 Dec: the back link names where you came from).
  await ready(page, `/studio/v-1?chat=${CHAT_ID(1)}`);
  await expect(
    page.getByRole("main").getByRole("link", { name: "Chat", exact: true }),
  ).toHaveAttribute("href", new RegExp(`/studio/chat/${CHAT_ID(1)}$`));
});

test("chat history: the history icon lists this client's chats, opens another, New chat", async ({
  page,
}, info) => {
  const s = await setup(page);
  const chat = (n: number, title: string, hoursAgo: number) => ({
    id: CHAT_ID(n),
    client_id: "client-1",
    title,
    platform: "instagram",
    size: "4:5",
    visual_id: null,
    created_at: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString(),
    updated_at: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString(),
  });
  s.chats.push(
    chat(1, "Black Friday post, big 40% off", 1),
    chat(2, "Myth or fact: sleep and recovery", 30),
    chat(3, "Heart Month carousel", 24 * 6),
  );
  const said = (n: number, chatId: string, body: string) => ({
    id: `h-${n}`,
    chat_id: chatId,
    role: "user",
    body,
    chips: null,
    options: null,
    change: null,
    visual_id: null,
    before: null,
    scene: null,
    photo: null,
    created_at: NOW.toISOString(),
  });
  s.messages.push(
    said(1, CHAT_ID(1), "Black Friday post, big 40% off"),
    said(2, CHAT_ID(2), "Myth or fact: sleep and recovery"),
  );
  await ready(page, `/studio/chat/${CHAT_ID(1)}`);
  await page.getByRole("button", { name: "Chat history" }).click();
  const drawer = page.getByRole("dialog", { name: "Chats" });
  await expect(drawer).toBeVisible();
  const list = drawer.getByRole("list", { name: "Chats with Blip" });
  await expect(list.getByRole("link")).toHaveCount(3);
  await expect(list.getByRole("link", { name: /Black Friday post/ })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(drawer.getByRole("link", { name: "New chat" })).toHaveAttribute("href", /\/studio$/);
  await settle(page);
  if (isPhone(page)) await tapTargetsOk(page);
  await expect(drawer).toHaveScreenshot(`studio-chat-history-${info.project.name}.png`);

  // 4 Dec: each chat's ⋯ menu, always visible: Rename (a small dialog) and Delete (a confirm; posts stay).
  const menu = drawer.getByRole("button", { name: "Actions for Heart Month carousel" });
  await expect(menu).toBeVisible();
  await menu.click();
  await drawer.getByRole("button", { name: "Rename", exact: true }).click();
  const rename = page.getByRole("dialog", { name: "Rename chat" });
  const name = rename.getByRole("textbox", { name: "Chat name" });
  await expect(name).toHaveValue("Heart Month carousel");
  await name.fill("Heart Month, final");
  await name.press("Enter");
  await expect(rename).toBeHidden();
  await expect(list.getByRole("link", { name: /Heart Month, final/ })).toBeVisible();
  expect(s.chats.find((c) => c.id === CHAT_ID(3))).toMatchObject({ title: "Heart Month, final" });
  if (isPhone(page)) await tapTargetsOk(page);
  await drawer.getByRole("button", { name: "Actions for Heart Month, final" }).click();
  await drawer.getByRole("button", { name: "Delete", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "Delete this chat?" });
  await expect(confirm.getByText("The posts it made stay in Studio.")).toBeVisible();
  await confirm.getByRole("button", { name: "Delete chat" }).click();
  await expect(list.getByRole("link")).toHaveCount(2);
  expect(s.chats.map((c) => c.id)).not.toContain(CHAT_ID(3));

  await list.getByRole("link", { name: /Myth or fact/ }).click();
  await expect(drawer).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/studio/chat/${CHAT_ID(2)}$`));
  await expect(page.getByText("Myth or fact: sleep and recovery").first()).toBeVisible();
  await expect(page.getByText("Black Friday post, big 40% off")).toHaveCount(0);
});

test("smart starts update themselves (3 Dec): a card or an idea with a post isn't offered again", async ({
  page,
}) => {
  const s = await setup(page);
  const idea = (id: string, note: string) => ({
    id,
    client_id: "client-1",
    kind: "note",
    note,
    tags: [],
    created_at: NOW.toISOString(),
  });
  await page.route("**/rest/v1/ideas**", (r) =>
    r.fulfill(json([idea("i1", "Three GLP-1 myths"), idea("i2", "Winter walks, warm drinks")])),
  );
  await ready(page, "/studio");
  const starts = page.getByRole("list", { name: "Smart starts" });
  await expect(starts.getByRole("button", { name: /2 cards need visuals/ })).toBeVisible();
  await expect(starts.getByText("“Three GLP-1 myths”")).toBeVisible();

  // A post made from card k1 (not attached yet) and one from idea i1.
  s.visuals.push(
    { id: "v-a", origin_card_id: "k1", card_id: null, idea_id: null } as never,
    { id: "v-b", origin_card_id: null, card_id: null, idea_id: "i1" } as never,
  );
  await page.reload();
  await expect(starts.getByRole("button", { name: /1 card needs visuals/ })).toContainText(
    "Fri 4 Dec · Holiday eating, no guilt",
  );
  await expect(starts.getByText("“Winter walks, warm drinks”")).toBeVisible();
  await expect(starts.getByText("“Three GLP-1 myths”")).toHaveCount(0);
});

test("19b / M28 making a post: options, edit, versions, attach to card", async ({ page }, info) => {
  const s = await setup(page);
  const phone = isPhone(page);
  // 09 "Make a visual" on card k1 (Studio home 19a is now Blip's start, 19m).
  await ready(page, "/studio/new?card=k1");

  // One make-options call, then the maker opens on the new draft.
  await expect(page).toHaveURL(/\/c\/obu-health\/studio\/v-1$/);
  expect(s.optionsCalls()).toBe(1);
  await expect(
    page.getByRole("heading", { name: "Myth vs fact: GLP-1 is a shortcut", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText(/Instagram carousel · Thu 3 Dec · from the calendar/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Why this post" })).toBeVisible();
  await expect(page.getByText(/Based on OBU Health’s pillar Myth-busting/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Option \d:/ })).toHaveCount(4);
  await expect(page.getByRole("button", { name: /^Option 1:/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await settle(page);
  await noSidewaysScroll(page);
  if (phone) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`studio-maker-${info.project.name}.png`, { fullPage: true });

  // Pick option 2: saved straight away as an option pick.
  await page.getByRole("button", { name: /^Option 2:/ }).click();
  await expect.poll(() => s.saves.map((x) => x.reason)).toEqual(["option"]);
  expect(s.saves[0].note).toBe("picked option 2");

  if (phone) {
    await page.getByRole("button", { name: "Use this one" }).click();
    await expect(page.getByText("Step 2 of 3")).toBeVisible();
    await expect(page.getByRole("button", { name: "Slide 1" })).toBeVisible();
    await settle(page);
    await tapTargetsOk(page);
    await expect(page).toHaveScreenshot(`studio-maker-edit-${info.project.name}.png`, {
      fullPage: true,
    });
  }

  // Edit the headline: alt text follows; auto-saved once typing stops.
  const headline = page.getByRole("textbox", { name: phone ? "Headline · slide 1" : "Headline" });
  await headline.fill("Myth: GLP-1 is a shortcut");
  await expect(page.getByRole("textbox", { name: /Alt text/ })).toHaveValue(
    /Myth: GLP-1 is a shortcut/,
  );
  await expect.poll(() => s.saves.map((x) => x.reason)).toEqual(["option", "edit"]);
  expect(s.saves[1].note).toBe("edited slide 1");
  await expect(page.getByText("saved just now").first()).toBeVisible();

  if (!phone) {
    // A carousel: the slide strip, a new slide, Alt + → moves it.
    await expect(page.getByRole("button", { name: /^Slide \d$/ })).toHaveCount(4);
    await page.getByRole("button", { name: "Add a slide" }).click();
    await expect(page.getByRole("button", { name: /^Slide \d$/ })).toHaveCount(5);
    await expect(page.getByRole("heading", { name: "Slide 5 of 5" })).toBeVisible();
    await page.getByRole("button", { name: "Remove slide" }).click();
    await expect(page.getByRole("heading", { name: "Slide 4 of 5" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Slide \d$/ })).toHaveCount(4);
    // Style: Brand.
    await page.getByRole("radio", { name: "Brand" }).click();
    await expect.poll(() => s.saves.at(-1)?.note).toBe("changed the style to Brand");
  }

  // Versions (19i): newest first, Restore saves the old one again.
  await page.getByRole("button", { name: "History" }).click();
  const drawer = page.getByRole("dialog", { name: "History" });
  await expect(drawer.getByText("Blip made 4 options")).toBeVisible();
  await expect(drawer.getByText("Fatima picked option 2")).toBeVisible();
  await expect(drawer.getByText("Current", { exact: true })).toBeVisible();
  await expect(
    drawer.getByText("Restoring keeps the current version too, so nothing is lost."),
  ).toBeVisible();
  await settle(page);
  if (!phone) await expect(drawer).toHaveScreenshot(`studio-versions-${info.project.name}.png`);
  const restore = drawer.getByRole("listitem").filter({ hasText: "Blip made 4 options" });
  await restore.getByRole("button", { name: "Restore" }).click();
  await expect(drawer).toHaveCount(0);
  await expect.poll(() => s.saves.at(-1)?.reason).toBe("restore");
  expect(s.saves.at(-1)?.note).toMatch(/^restored \d\d:\d\d$/);
  await expect(headline).toHaveValue("Myth vs fact: GLP-1 is a shortcut");
  if (!phone)
    await expect(page.getByRole("button", { name: /^Option 1:/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

  // Attach to card: made from k1, so it goes straight there; a toast with Open card.
  if (phone) {
    await page.getByRole("button", { name: "Next: check" }).click();
    await expect(page.getByText("Carousel · 4 slides")).toBeVisible();
  }
  await page.getByRole("button", { name: "Attach to card" }).click();
  await expect.poll(() => s.saves.at(-1)?.card_id).toBe("k1");
  await expect(page.getByText("Visual attached to Thu 3 Dec")).toBeVisible();
  await page.getByRole("button", { name: "Open card" }).click();
  await expect(page).toHaveURL(/\/calendar\?date=2026-12-03&card=k1/);

  // 09: the card's Visual block.
  const panel = page.getByRole("dialog", { name: /Myth vs fact/ });
  await expect(panel.getByText("Carousel · 4 slides")).toBeVisible();
  await expect(panel.getByText("Made in Studio · 2 Dec")).toBeVisible();
  await expect(panel.getByRole("link", { name: "Edit in Studio" })).toHaveAttribute(
    "href",
    /\/studio\/v-1$/,
  );
});

/** Google Fonts stand-in: the brand fonts drawn with our own woff2 files, so exports can wait for real fonts. */
async function serveBrandFonts(page: Page) {
  const face = (origin: string, family: string, weight: number, file: string) =>
    `/* latin */ @font-face { font-family: '${family}'; font-style: normal; font-weight: ${weight}; src: url(${origin}/fonts/${file}) format('woff2'); }`;
  await page.route("https://fonts.googleapis.com/**", (r) => {
    const origin = new URL(page.url()).origin;
    return r.fulfill({
      status: 200,
      contentType: "text/css",
      body: [
        face(origin, "Fraunces", 500, "BDOGrotesk-Medium.woff2"),
        face(origin, "Inter Tight", 400, "BDOGrotesk-Regular.woff2"),
      ].join("\n"),
    });
  });
}

const pngSize = (b: Buffer) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

test("19g Download: ZIP with alt text and caption, PDF, Copy for Figma; card drawer too", async ({
  page,
  context,
}, info) => {
  const s = await setup(page);
  await serveBrandFonts(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const phone = isPhone(page);
  await ready(page, "/studio/new?card=k1");
  await expect(page).toHaveURL(/\/studio\/v-1$/);
  if (phone) {
    await page.getByRole("button", { name: "Use this one" }).click();
    await page.getByRole("button", { name: "Next: check" }).click();
  }
  await page.getByRole("button", { name: "Download", exact: true }).click();
  const dl = page.getByRole("dialog", { name: "Download" });
  await expect(dl.getByRole("radio", { name: /ZIP of PNGs/ })).toBeChecked();
  await expect(dl.getByText("4 slides, 1080 × 1350, for Instagram")).toBeVisible();
  await expect(dl.getByText("Coming soon")).toBeVisible();
  await expect(
    dl.getByRole("checkbox", { name: "Alt text for each slide (text file)" }),
  ).toBeChecked();
  await expect(
    dl.getByRole("checkbox", { name: "Caption and hashtags (text file)" }),
  ).toBeChecked();
  await settle(page);
  await noSidewaysScroll(page);
  if (phone) await tapTargetsOk(page);
  await expect(dl).toHaveScreenshot(`studio-download-${info.project.name}.png`);

  // ZIP: 4 PNGs at full size, the alt text and the card's caption.
  const [zip] = await Promise.all([
    page.waitForEvent("download"),
    dl.getByRole("button", { name: "Download ZIP" }).click(),
  ]);
  expect(zip.suggestedFilename()).toBe("myth-vs-fact-glp-1-is-a-shortcut.zip");
  const files = unzipSync(new Uint8Array(readFileSync((await zip.path())!)));
  const base = "myth-vs-fact-glp-1-is-a-shortcut";
  expect(Object.keys(files).sort()).toEqual(
    [1, 2, 3, 4]
      .map((n) => `${base}-${n}.png`)
      .concat([`${base}-alt-text.txt`, `${base}-caption.txt`])
      .sort(),
  );
  expect(pngSize(Buffer.from(files[`${base}-1.png`]))).toEqual({ w: 1080, h: 1350 });
  expect(new TextDecoder().decode(files[`${base}-alt-text.txt`])).toMatch(/^Slide 1 of 4: /);
  expect(new TextDecoder().decode(files[`${base}-caption.txt`])).toBe(
    "Three myths about GLP-1, cleared up by our clinicians.\n",
  );
  await expect(page.getByText("Downloaded")).toBeVisible();
  await expect(dl).toHaveCount(0);

  // PDF: one page per slide (the text files follow it as their own downloads).
  await page.getByRole("button", { name: "Download", exact: true }).click();
  await dl.getByText("PDF", { exact: true }).click();
  await dl.getByRole("checkbox", { name: "Alt text for each slide (text file)" }).uncheck();
  await dl.getByRole("checkbox", { name: "Caption and hashtags (text file)" }).uncheck();
  const [pdf] = await Promise.all([
    page.waitForEvent("download"),
    dl.getByRole("button", { name: "Download PDF" }).click(),
  ]);
  expect(pdf.suggestedFilename()).toBe(`${base}.pdf`);
  const doc = await PDFDocument.load(readFileSync((await pdf.path())!));
  expect(doc.getPageCount()).toBe(4);

  // Copy for Figma: every slide, as named groups with real text, on the clipboard.
  await page.getByRole("button", { name: "Download", exact: true }).click();
  await dl.getByText("Copy for Figma", { exact: true }).click();
  await expect(dl.getByText("Also include")).toHaveCount(0);
  await dl.getByRole("button", { name: "Copy for Figma" }).click();
  await expect(page.getByText("Copied. Paste it into Figma (⌘V or Ctrl+V).")).toBeVisible();
  const svg = await page.evaluate(() => navigator.clipboard.readText());
  expect(svg).toMatch(/^<svg /);
  expect(svg).toContain('<g id="Slide 4"');
  expect(svg).toContain("</tspan></text>");
  expect(svg).not.toContain("@font-face");

  // 09: the card drawer has Download beside Edit in Studio.
  s.visuals[0].card_id = "k1";
  await page.goto(appUrl("/calendar?date=2026-12-03&card=k1"));
  const panel = page.getByRole("dialog", { name: /Myth vs fact/ });
  await panel.getByRole("button", { name: "Download" }).click();
  await expect(page.getByRole("dialog", { name: "Download" })).toBeVisible();
});

test("19g Download waits for the brand fonts: if they never load, nothing is exported", async ({
  page,
}) => {
  await setup(page); // Google Fonts answers with an empty stylesheet
  await ready(page, "/studio/new?card=k2");
  await expect(page).toHaveURL(/\/studio\/v-1$/);
  if (isPhone(page)) {
    await page.getByRole("button", { name: "Use this one" }).click();
    await page.getByRole("button", { name: "Next: check" }).click();
  }
  let downloads = 0;
  page.on("download", () => downloads++);
  await page.getByRole("button", { name: "Download", exact: true }).click();
  const dl = page.getByRole("dialog", { name: "Download" });
  // A TikTok cover: one picture.
  await expect(dl.getByText("One picture, 1080 × 1920, for TikTok")).toBeVisible();
  await dl.getByRole("button", { name: "Download PNG" }).click();
  await expect(
    page.getByText("The brand fonts didn’t load, so nothing was exported. Try again."),
  ).toBeVisible({ timeout: 10_000 });
  expect(downloads).toBe(0);
});

// ───────────────────────────────────────────── S3 + S4 (19b checks, 19j, 19k, M28c)

const ME = "00000000-0000-4000-8000-000000000001";
const RYAN = "00000000-0000-4000-8000-000000000002";

/** Review stubs: send / approve / posted change the in-memory visual like the database functions do. */
async function reviewStubs(page: Page, s: Awaited<ReturnType<typeof setup>>) {
  const reviews: Record<string, unknown>[] = [];
  const rpcs: { fn: string; body: Record<string, unknown> }[] = [];
  const checks: unknown[] = [];
  await page.route("**/rest/v1/rpc/team_members", (r) =>
    r.fulfill(
      json([
        {
          id: ME,
          email: "fatima.noor@breakthirty.com",
          full_name: "Fatima Noor",
          role: "admin",
          disabled_at: null,
          last_sign_in_at: null,
          created_at: "2026-11-01T00:00:00Z",
        },
        {
          id: RYAN,
          email: "ryan@breakthirty.com",
          full_name: "Ryan Lee",
          role: "member",
          disabled_at: null,
          last_sign_in_at: null,
          created_at: "2026-11-01T00:00:00Z",
        },
      ]),
    ),
  );
  // One post's rows (visual_id=eq.…), or the client's (the Posts view). Rows without a post are v-1's.
  await page.route("**/rest/v1/visual_reviews**", (r) => {
    const id = new URL(r.request().url()).searchParams.get("visual_id")?.slice(3);
    const all = reviews.map((x) => ({ visual_id: "v-1", ...x }));
    return r.fulfill(json(id ? all.filter((x) => x.visual_id === id) : all));
  });
  // Review flow (3 Dec): comments on posts, in memory.
  const comments: Record<string, unknown>[] = [];
  await page.route("**/rest/v1/visual_comments**", (r) => {
    if (r.request().method() === "POST") {
      const body = r.request().postDataJSON() as Record<string, unknown>;
      comments.push({
        id: `c-${comments.length + 1}`,
        ...body,
        author_id: ME,
        resolved_at: null,
        created_at: NOW.toISOString(),
        author: { full_name: "Fatima Noor", email: "fatima.noor@breakthirty.com" },
      });
      return r.fulfill({ status: 201, body: "" });
    }
    return r.fulfill(json(comments));
  });
  for (const fn of [
    "send_visual",
    "approve_visual",
    "mark_visual_posted",
    "request_visual_changes",
  ]) {
    await page.route(`**/rest/v1/rpc/${fn}`, (r) => {
      const body = r.request().postDataJSON() as Record<string, unknown>;
      rpcs.push({ fn, body });
      const v = s.visuals.find((x) => x.id === body.p_visual) as Record<string, unknown>;
      if (fn === "send_visual") {
        for (const id of body.p_people as string[])
          reviews.unshift({
            id: `r-${id}`,
            reviewer_id: id,
            kind: body.p_kind,
            note: body.p_note,
            requested_by: ME,
            requested_at: NOW.toISOString(),
            done_at: null,
          });
        v.status = "in_review";
        return r.fulfill(json((body.p_people as string[]).length));
      }
      if (fn === "approve_visual") {
        Object.assign(v, {
          status: "approved",
          approved_by: ME,
          approved_at: NOW.toISOString(),
          approval_note: body.p_note,
        });
        for (const x of reviews) x.done_at = NOW.toISOString();
      }
      if (fn === "mark_visual_posted") v.status = "posted";
      if (fn === "request_visual_changes") {
        Object.assign(v, {
          status: "changes_requested",
          changes_by: ME,
          changes_at: NOW.toISOString(),
          changes_note: body.p_note,
        });
        for (const x of reviews) x.done_at = NOW.toISOString();
      }
      return r.fulfill({ status: 204, body: "" });
    });
  }
  // check-claims { visualId }: the result for the post's current words (same text and hash as the server).
  await page.route("**/functions/v1/check-claims", (r) => {
    const body = r.request().postDataJSON() as { visualId?: string };
    const v = s.visuals.find((x) => x.id === body.visualId) as { spec: never } | undefined;
    if (!v) return r.fallback();
    const draft = visualDraft(v.spec, "Three myths about GLP-1, cleared up by our clinicians.");
    const result = {
      v: 1,
      hash: textHash(draft),
      voiceSet: true,
      voice: { status: "ok", issues: [] },
      health: true,
      claims: {
        status: "flagged",
        issues: [{ quote: "GLP-1", why: "Name the treatment carefully: say it's prescribed." }],
      },
      checkedAt: NOW.toISOString(),
    };
    checks.push(body);
    (v as Record<string, unknown>).checks = result; // saved on the post, as check-claims does
    return r.fulfill(json(result));
  });
  return { reviews, rpcs, checks, comments };
}

test("S3 + S4 (19b, 19j, 19k, M28c): checks, Send for review, Approve with a note, Mark as posted, locked + Make a copy", async ({
  page,
}, info) => {
  const s = await setup(page);
  const r = await reviewStubs(page, s);
  const phone = isPhone(page);
  await ready(page, "/studio/new?card=k1");
  await expect(page).toHaveURL(/\/studio\/v-1$/);
  if (phone) {
    await page.getByRole("button", { name: "Use this one" }).click();
    await page.getByRole("button", { name: "Next: check" }).click();
  }

  // S3: the AI checks run once the words have settled (~2 s), then show with the code checks.
  const checks = page.getByRole("list", { name: "Checks" }).filter({ visible: true });
  await expect(checks.getByText("Sounds like OBU Health")).toBeVisible();
  await expect(checks.getByText(/No health claims/)).toBeVisible();
  await expect(checks.getByText("“GLP-1”")).toBeVisible({ timeout: 10_000 });
  await expect(checks.getByText("Alt text on every slide")).toBeVisible();
  expect(r.checks).toEqual([{ visualId: "v-1" }]);

  // 19j: Send for review → the cards' popover, "They see the visual, the caption and the checks."
  await page.getByRole("button", { name: "Send for review" }).filter({ visible: true }).click();
  const send = page.getByRole("dialog", { name: "Send for review" });
  await expect(send.getByText("They see the visual, the caption and the checks.")).toBeVisible();
  await send.getByRole("checkbox", { name: "Ryan Lee" }).check();
  await send.getByRole("textbox", { name: "Note (optional)" }).fill("Is the dark cover too heavy?");
  await send.getByRole("button", { name: "Send to Ryan" }).click();
  await expect
    .poll(() => r.rpcs.at(-1))
    .toMatchObject({
      fn: "send_visual",
      body: {
        p_visual: "v-1",
        p_people: [RYAN],
        p_kind: "approve",
        p_note: "Is the dark cover too heavy?",
      },
    });
  await expect(
    page
      .getByText(/In review · Ryan/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();

  // Ryan asks me instead (as if): the review screen, Approve with an optional note.
  r.reviews.unshift({
    id: "r-me",
    reviewer_id: ME,
    kind: "approve",
    note: null,
    requested_by: RYAN,
    requested_at: NOW.toISOString(),
    done_at: null,
  });
  await page.reload();
  await page
    .getByRole("button", { name: "Approve", exact: true })
    .filter({ visible: true })
    .click();
  const approve = page.getByRole("dialog", { name: "Approve this post?" });
  await approve.getByRole("textbox", { name: "Note (optional)" }).fill("Love the dark cover.");
  await approve.getByRole("button", { name: "Approve" }).click();
  await expect
    .poll(() => r.rpcs.at(-1))
    .toMatchObject({
      fn: "approve_visual",
      body: { p_visual: "v-1", p_note: "Love the dark cover." },
    });
  // 19k: dark pill, the approved line, Mark as posted + Download.
  await expect(
    page
      .getByText(/Approved by Fatima/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Fatima approved: “Love the dark cover.” Editing now makes a new version and asks again.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Send for review" })).toHaveCount(0);
  await settle(page);
  await noSidewaysScroll(page);
  if (phone) await tapTargetsOk(page);
  await expect(checks.getByText("“GLP-1”")).toBeVisible();
  await expect(page).toHaveScreenshot(`studio-approved-${info.project.name}.png`, {
    fullPage: true,
    mask: [page.getByRole("status")],
  });

  // Mark as posted → locked: the record of what went out. Make a copy to change it.
  await page.getByRole("button", { name: "Mark as posted" }).filter({ visible: true }).click();
  await expect.poll(() => r.rpcs.at(-1)?.fn).toBe("mark_visual_posted");
  await expect(page.getByText(/Posted, so it’s locked/)).toBeVisible();
  if (!phone) await expect(page.getByRole("textbox", { name: "Headline" })).toBeDisabled();
  await page.getByRole("button", { name: "Make a copy" }).click();
  await expect(page).toHaveURL(/\/studio\/v-2$/);
  expect(s.visuals[1]).toMatchObject({
    title: "Myth vs fact: GLP-1 is a shortcut (copy)",
    card_id: null,
  });
});

test("review flow (3 Dec): the reviewer's screen, In the feed, comments, Request changes, notes, Posts view", async ({
  page,
}, info) => {
  const s = await setup(page);
  const r = await reviewStubs(page, s);
  const phone = isPhone(page);
  await ready(page, "/studio/new?card=k1");
  await expect(page).toHaveURL(/\/studio\/v-1$/);

  // Ryan sent it to me with a note: I get the review screen, never the editor.
  r.reviews.unshift({
    id: "r-me",
    reviewer_id: ME,
    kind: "approve",
    note: "Is the dark cover too heavy?",
    requested_by: RYAN,
    requested_at: NOW.toISOString(),
    done_at: null,
  });
  Object.assign(s.visuals[0], { status: "in_review" });
  await page.reload();
  await expect(page.getByText("Ryan asked: “Is the dark cover too heavy?”")).toBeVisible();
  await expect(page.getByRole("figure", { name: "In the feed" })).toBeVisible();
  // One primary (Approve), Request changes, a quiet Download. No Attach, no Send for review, no editor.
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Request changes" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Download" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send for review" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Attach to/ })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Headline" })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Checks" }).getByText("“GLP-1”")).toBeVisible({
    timeout: 10_000,
  });

  // Comments on the post: the card thread, on the post.
  const box = page.getByRole("combobox", { name: "Add a comment" });
  await box.fill("Could the cover be a touch lighter?");
  await page.getByRole("button", { name: phone ? "Send" : "Comment", exact: true }).click();
  await expect(page.getByText("Could the cover be a touch lighter?")).toBeVisible();
  expect(r.comments[0]).toMatchObject({ visual_id: "v-1", parent_id: null });

  await settle(page);
  await noSidewaysScroll(page);
  if (phone) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`studio-review-${info.project.name}.png`, {
    fullPage: true,
    mask: [page.getByRole("status")],
  });

  // Request changes: a note is required; it goes back to the author.
  await page.getByRole("button", { name: "Request changes" }).click();
  const ask = page.getByRole("dialog", { name: "Request changes?" });
  await expect(ask.getByRole("button", { name: "Request changes" })).toBeDisabled();
  await ask.getByRole("textbox", { name: "What should change" }).fill("A lighter cover, please.");
  await ask.getByRole("button", { name: "Request changes" }).click();
  await expect
    .poll(() => r.rpcs.at(-1))
    .toMatchObject({
      fn: "request_visual_changes",
      body: { p_visual: "v-1", p_note: "A lighter cover, please." },
    });
  await expect(
    page.getByText(/Changes requested by Fatima: “A lighter cover, please.”/),
  ).toBeVisible();
  // Whoever asked for the changes never sends it back for review.
  if (phone) {
    await page.getByRole("button", { name: "Use this one" }).click();
    await page.getByRole("button", { name: "Next: check" }).click();
  }
  await expect(
    page
      .getByText(/Changes requested · Fatima/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Send for review" })).toHaveCount(0);

  // Posts view: Waiting for me first (Ryan's other post), counts, then Drafts with the changed one.
  s.visuals.push({
    ...s.visuals[0],
    id: "v-9",
    title: "Holiday eating, no guilt",
    status: "in_review",
    changes_by: null,
    changes_note: null,
  } as never);
  r.reviews.unshift({
    id: "r-9",
    visual_id: "v-9",
    reviewer_id: ME,
    kind: "approve",
    note: null,
    requested_by: RYAN,
    requested_at: NOW.toISOString(),
    done_at: null,
  });
  for (const x of r.reviews) if (!x.visual_id) x.visual_id = "v-1";
  await ready(page, "/studio/posts");
  const show = page.getByRole("group", { name: "Show" });
  await expect(show.getByRole("button").first()).toHaveText("Waiting for me · 1");
  await expect(show.getByRole("button", { name: "Waiting for me · 1" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(show.getByRole("button", { name: "Drafts · 1" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Holiday eating, no guilt/ })).toBeVisible();
  await settle(page);
  await noSidewaysScroll(page);
  if (phone) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`studio-posts-${info.project.name}.png`, { fullPage: true });
  await show.getByRole("button", { name: "Drafts · 1" }).click();
  await expect(
    page.getByRole("link", { name: /Myth vs fact.*Changes requested · Fatima/ }),
  ).toBeVisible();
});

test("Posts (4 Dec): the author deletes (a review is cancelled), a posted post is archived", async ({
  page,
}) => {
  const s = await setup(page);
  await reviewStubs(page, s);
  await ready(page, "/studio/new?card=k1");
  await expect(page).toHaveURL(/\/studio\/v-1$/);
  const base = s.visuals[0] as Record<string, unknown>;
  Object.assign(base, { title: "Draft post", created_by: ME });
  s.visuals.push(
    { ...base, id: "v-r", title: "In review post", status: "in_review" } as never,
    { ...base, id: "v-p", title: "Posted post", status: "posted", archived_at: null } as never,
    { ...base, id: "v-o", title: "Ryan’s draft", created_by: RYAN } as never,
  );
  const calls: { fn: string; body: Record<string, unknown> }[] = [];
  await page.route("**/rest/v1/rpc/delete_visual", (r) => {
    const body = r.request().postDataJSON() as { p_visual: string };
    calls.push({ fn: "delete_visual", body });
    const i = s.visuals.findIndex((v) => v.id === body.p_visual);
    const told = (s.visuals[i] as unknown as { status: string }).status === "in_review" ? 1 : 0;
    s.visuals.splice(i, 1);
    return r.fulfill(json(told));
  });
  await page.route("**/rest/v1/rpc/archive_visual", (r) => {
    const body = r.request().postDataJSON() as { p_visual: string; p_archived: boolean };
    calls.push({ fn: "archive_visual", body });
    Object.assign(
      s.visuals.find((v) => v.id === body.p_visual)!,
      {
        archived_at: body.p_archived ? NOW.toISOString() : null,
      },
    );
    return r.fulfill({ status: 204, body: "" });
  });

  // Drafts: your own has Delete; someone else's has no menu.
  await ready(page, "/studio/posts?filter=drafts");
  await expect(page.getByRole("button", { name: "Actions for Ryan’s draft" })).toHaveCount(0);
  await page.getByRole("button", { name: "Actions for Draft post" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  const del = page.getByRole("dialog", { name: "Delete “Draft post”?" });
  await expect(del.getByText("This can’t be undone.")).toBeVisible();
  await del.getByRole("button", { name: "Delete post" }).click();
  await expect(page.getByRole("link", { name: /Draft post/ })).toHaveCount(0);
  expect(calls.at(-1)).toEqual({ fn: "delete_visual", body: { p_visual: "v-1" } });

  // In review: the confirm says it cancels the review; the people asked are told.
  await page
    .getByRole("group", { name: "Show" })
    .getByRole("button", { name: /In review/ })
    .click();
  await page.getByRole("button", { name: "Actions for In review post" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  const cancel = page.getByRole("dialog", { name: "Delete “In review post”?" });
  await expect(cancel.getByText(/This cancels the review/)).toBeVisible();
  await cancel.getByRole("button", { name: "Delete post" }).click();
  await expect(
    page.getByRole("status").getByText("Review cancelled · 1 person told"),
  ).toBeVisible();

  // Posted: no Delete, Archive instead; then it's only under Archived, where Unarchive brings it back.
  await page
    .getByRole("group", { name: "Show" })
    .getByRole("button", { name: /Posted/ })
    .click();
  await page.getByRole("button", { name: "Actions for Posted post" }).click();
  await expect(page.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Archive “Posted post”?" })
    .getByRole("button", { name: "Archive" })
    .click();
  await expect(page.getByRole("link", { name: /Posted post/ })).toHaveCount(0);
  const archived = page
    .getByRole("group", { name: "Show" })
    .getByRole("button", { name: "Archived · 1" });
  await archived.click();
  await expect(page.getByRole("link", { name: /Posted post/ })).toBeVisible();
  if (isPhone(page)) await tapTargetsOk(page);
  await page.getByRole("button", { name: "Actions for Posted post" }).click();
  await page.getByRole("button", { name: "Unarchive" }).click();
  await expect
    .poll(() => calls.at(-1))
    .toEqual({
      fn: "archive_visual",
      body: { p_visual: "v-p", p_archived: false },
    });
});

test("Posts Select mode (4 Dec): tick several, Select all, one confirm that sums it up", async ({
  page,
}) => {
  const s = await setup(page);
  await reviewStubs(page, s);
  await ready(page, "/studio/new?card=k1");
  await expect(page).toHaveURL(/\/studio\/v-1$/);
  const base = s.visuals[0] as Record<string, unknown>;
  Object.assign(base, { title: "Draft one", created_by: ME });
  s.visuals.push(
    { ...base, id: "v-2", title: "Draft two" } as never,
    { ...base, id: "v-r", title: "In review post", status: "in_review" } as never,
    { ...base, id: "v-p", title: "Posted post", status: "posted", archived_at: null } as never,
    { ...base, id: "v-o", title: "Ryan’s draft", created_by: RYAN } as never,
  );
  const calls: string[] = [];
  await page.route("**/rest/v1/rpc/delete_visual", (r) => {
    const { p_visual } = r.request().postDataJSON() as { p_visual: string };
    calls.push(`delete:${p_visual}`);
    const i = s.visuals.findIndex((v) => v.id === p_visual);
    const told = (s.visuals[i] as unknown as { status: string }).status === "in_review" ? 1 : 0;
    s.visuals.splice(i, 1);
    return r.fulfill(json(told));
  });
  await page.route("**/rest/v1/rpc/archive_visual", (r) => {
    const { p_visual } = r.request().postDataJSON() as { p_visual: string };
    calls.push(`archive:${p_visual}`);
    Object.assign(
      s.visuals.find((v) => v.id === p_visual)!,
      { archived_at: NOW.toISOString() },
    );
    return r.fulfill({ status: 204, body: "" });
  });

  await ready(page, "/studio/posts?filter=drafts");
  await page.getByRole("button", { name: "Select", exact: true }).click();
  // Someone else's draft can't be ticked; Select all takes what this filter shows that you can change.
  await expect(page.getByRole("checkbox", { name: "Select Ryan’s draft" })).toHaveCount(0);
  await page.getByRole("button", { name: "Select all (2)" }).click();
  await expect(page.getByText("2 selected")).toBeVisible();
  // Other filters add to the selection: the posted one, then the one in review.
  const show = page.getByRole("group", { name: "Show" });
  await show.getByRole("button", { name: /Posted/ }).click();
  await page.getByRole("checkbox", { name: "Select Posted post" }).check();
  await show.getByRole("button", { name: /In review/ }).click();
  await page.getByRole("checkbox", { name: "Select In review post" }).check();
  await expect(page.getByText("4 selected")).toBeVisible();
  if (isPhone(page)) await tapTargetsOk(page);
  await page
    .getByRole("toolbar", { name: "Selected posts" })
    .getByRole("button", { name: "Delete and archive" })
    .click();
  const confirm = page.getByRole("dialog", { name: "Delete 3 posts and archive 1 posted one?" });
  await expect(confirm.getByText(/1 is in review: the review is cancelled/)).toBeVisible();
  await confirm.getByRole("button", { name: "Delete and archive" }).click();
  await expect(page.getByRole("status").getByText("Deleted 3 · archived 1")).toBeVisible();
  await expect(
    page.getByRole("status").getByText("Review cancelled · 1 person told"),
  ).toBeVisible();
  expect(calls.sort()).toEqual(["archive:v-p", "delete:v-1", "delete:v-2", "delete:v-r"]);
  await expect(page.getByRole("toolbar", { name: "Selected posts" })).toHaveCount(0);
});

test("back navigation (4 Dec): ‹ Posts returns to the same filter; the browser back too", async ({
  page,
}) => {
  const s = await setup(page);
  await reviewStubs(page, s);
  await ready(page, "/studio/new?card=k1");
  await expect(page).toHaveURL(/\/studio\/v-1$/);
  Object.assign(s.visuals[0], { title: "Draft one", created_by: ME, card_id: "k1" });

  await ready(page, "/studio/posts?filter=drafts");
  await page.getByRole("link", { name: /Draft one/ }).click();
  await expect(page).toHaveURL(/\/studio\/v-1$/);
  const back = page.getByRole("link", { name: "Posts", exact: true }).filter({ visible: true });
  await expect(back).toBeVisible();
  await back.click();
  await expect(page).toHaveURL(/\/studio\/posts\?filter=drafts$/);

  // The browser's back button does the same.
  await page.getByRole("link", { name: /Draft one/ }).click();
  await expect(page).toHaveURL(/\/studio\/v-1$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/studio\/posts\?filter=drafts$/);

  // Opened without a page to return to (a reload, a pasted link): back to Studio.
  await ready(page, "/studio/v-1");
  await expect(
    page.getByRole("link", { name: "Studio", exact: true }).filter({ visible: true }),
  ).toHaveAttribute("href", /\/studio$/);
});

test("S6 (19l, 19c): versions for other platforms, Update versions, In the feed, Posts groups them", async ({
  page,
}, info) => {
  test.slow(); // one long journey through the maker, Posts and three feeds
  const s = await setup(page);
  await reviewStubs(page, s);
  await ready(page, "/studio/new?card=k1");
  await expect(page).toHaveURL(/\/studio\/v-1$/);
  Object.assign(s.visuals[0], { title: "Myth vs fact", created_by: ME, card_id: "k1" });
  const made: { p_visual: string; p_versions: Record<string, unknown>[] }[] = [];
  await page.route("**/rest/v1/rpc/make_versions", (r) => {
    const body = r.request().postDataJSON() as (typeof made)[number];
    made.push(body);
    const ids = body.p_versions.map((v) => {
      const id = `v-${s.visuals.length + 1}`;
      const cardId = `kv-${id}`;
      s.cards.push(
        card(cardId, "2026-12-03", "Myth vs fact", { platform: v.platform, format: v.card_format }),
      );
      s.visuals.push({
        ...(s.visuals[0] as Record<string, unknown>),
        id,
        parent_id: "v-1",
        platform: v.platform,
        format: v.format,
        spec: v.spec,
        card_id: cardId,
        status: "draft",
      } as never);
      return id;
    });
    return r.fulfill(json(ids));
  });
  const shorten: Record<string, unknown>[] = [];
  await page.route("**/functions/v1/shorten-text", (r) => {
    const body = r.request().postDataJSON() as { lines: { text: string }[] };
    shorten.push(body);
    return r.fulfill(json({ lines: body.lines.map(() => "Myth vs fact: a shortcut") }));
  });
  const phone = isPhone(page);
  const toCheckStep = async () => {
    if (!phone) return;
    await page.getByRole("button", { name: "Use this one" }).click();
    await page.getByRole("button", { name: "Next: check" }).click();
  };

  // 1) From the maker: "Make versions for TikTok, LinkedIn and Stories" (TikTok and LinkedIn ticked).
  await ready(page, "/studio/v-1");
  await toCheckStep();
  await page
    .getByRole("button", { name: "Make versions for TikTok, LinkedIn and Stories" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Make versions for other platforms" });
  await expect(dialog.getByText("Each version gets its own card on the same day.")).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "Instagram" })).toBeDisabled();
  await expect(dialog.getByText("4:5 · Carousel · Original")).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "TikTok cover" })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "LinkedIn" })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "X" })).not.toBeChecked();
  await expect(dialog.getByText("16:9", { exact: true })).toBeVisible();
  await settle(page);
  await expect(dialog).toHaveScreenshot(`s6-versions-dialog-${info.project.name}.png`);
  await dialog.getByRole("button", { name: "Make 2 versions" }).click();
  await expect(page.getByText("Made 2 versions")).toBeVisible();
  expect(made[0].p_visual).toBe("v-1");
  expect(made[0].p_versions.map((v) => [v.platform, v.format, v.card_format])).toEqual([
    ["tiktok", "cover", "video"],
    ["linkedin", "document", "document"],
  ]);
  const specs = made[0].p_versions.map((v) => v.spec as { size: string; slides: unknown[] });
  expect(specs.map((x) => x.size)).toEqual(["9:16", "doc"]);
  expect(specs[0].slides).toHaveLength(1); // a cover: the first slide
  expect(shorten).toHaveLength(0); // everything fitted: no AI

  // 2) The original lists them.
  const list = page.getByRole("region", { name: "2 versions for other platforms" });
  await expect(list.getByRole("link", { name: /TikTok cover/ })).toBeVisible();
  await expect(list.getByRole("link", { name: /LinkedIn/ })).toBeVisible();

  // 3) The original changes → Update versions re-flows both (an ordinary edit each).
  if (phone) await page.getByRole("button", { name: "Back" }).click();
  await page
    .getByRole("textbox", { name: "Headline" })
    .fill("Myth vs fact: GLP-1 is not a shortcut");
  if (phone) await page.getByRole("button", { name: "Next: check" }).click();
  await expect(list.getByText("The original changed since 2 versions were made.")).toBeVisible();
  await list.getByRole("button", { name: "Update versions" }).click();
  await expect(page.getByText("Updated 2 versions")).toBeVisible();
  const updates = s.saves.filter((x) => x.note === "updated it from the original");
  expect(updates).toHaveLength(2);
  await expect(list.getByText(/The original changed/)).toHaveCount(0);
  if (!phone) await expect(list).toHaveScreenshot(`s6-maker-versions-${info.project.name}.png`);

  // 4) A version: "Version of Myth vs fact", In the feed as TikTok.
  await list.getByRole("link", { name: /TikTok cover/ }).click();
  await expect(page).toHaveURL(/\/studio\/v-2$/);
  await expect(page.getByRole("link", { name: "Version of Myth vs fact" }).first()).toBeVisible();
  if (phone) await page.getByRole("button", { name: "Use this one" }).click();
  await page.getByRole("radio", { name: "In the feed" }).click();
  const tiktok = page.getByRole("figure", { name: "In the feed: TikTok" });
  await expect(tiktok).toBeVisible();
  await expect(tiktok.getByText("Three myths about GLP-1")).toBeVisible();
  await settle(page);
  // The phone tab bar, Ask Blip and toasts float over the page: not part of the mock.
  await page.addStyleTag({ content: ".fixed { visibility: hidden !important; }" });
  await expect(tiktok).toHaveScreenshot(`s6-feed-tiktok-${info.project.name}.png`, {});

  // 5) Posts: the original says "2 versions" and opens them; ⋯ Make versions for X and a Story, where a
  //    headline that no longer fits is shortened by Blip.
  const original = s.visuals[0] as Record<string, unknown> & {
    spec: { slides: { headline: string }[] };
  };
  original.spec.slides[0].headline = Array(12)
    .fill("A much longer headline about the myth")
    .join(" ");
  await ready(page, "/studio/posts?filter=drafts");
  const group = page.getByRole("button", { name: "2 versions" });
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await group.click();
  await expect(page.getByText("TikTok cover version")).toBeVisible();
  await expect(page.getByText("LinkedIn version")).toBeVisible();
  await settle(page);
  await expect(page.getByRole("main")).toHaveScreenshot(
    `s6-posts-versions-${info.project.name}.png`,
    {
      mask: [page.locator(".mono-label")],
    },
  );
  await page.getByRole("button", { name: "Actions for Myth vs fact" }).first().click();
  await page.getByRole("button", { name: "Make versions…" }).click();
  await expect(dialog.getByText("4:5 · Carousel · Original")).toBeVisible();
  await expect(dialog.getByText("9:16 · Made")).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "TikTok cover" })).toBeDisabled();
  await dialog.getByRole("checkbox", { name: "X" }).check();
  await dialog.getByRole("checkbox", { name: "Story" }).check();
  await dialog.getByRole("button", { name: "Make 2 versions" }).click();
  await expect(page.getByText("Made 2 versions")).toBeVisible();
  expect(shorten.length).toBeGreaterThan(0);
  const xSpec = made[1].p_versions[1].spec as { size: string; slides: { headline: string }[] };
  expect(made[1].p_versions.map((v) => [v.platform, v.format])).toEqual([
    ["instagram", "story"],
    ["x", "post"],
  ]);
  expect(xSpec.size).toBe("16:9");
  expect(xSpec.slides[0].headline).toBe("Myth vs fact: a shortcut");
  await expect(page.getByRole("button", { name: "4 versions" })).toBeVisible();

  // 6) The Story's feed: progress bars, a reply bar, no caption.
  await ready(page, "/studio/v-4");
  if (phone) await page.getByRole("button", { name: "Use this one" }).click();
  await page.getByRole("radio", { name: "In the feed" }).click();
  const story = page.getByRole("figure", { name: "In the feed: Story" });
  await expect(story.getByText("Send message")).toBeVisible();
  // …and the LinkedIn one: the caption above the picture.
  await ready(page, "/studio/v-3");
  if (phone) await page.getByRole("button", { name: "Use this one" }).click();
  await page.getByRole("radio", { name: "In the feed" }).click();
  const linkedin = page.getByRole("figure", { name: "In the feed: LinkedIn" });
  await expect(linkedin.getByText("Three myths about GLP-1")).toBeVisible();
  await settle(page);
  // The phone tab bar, Ask Blip and toasts float over the page: not part of the mock.
  await page.addStyleTag({ content: ".fixed { visibility: hidden !important; }" });
  await expect(linkedin).toHaveScreenshot(`s6-feed-linkedin-${info.project.name}.png`, {});
  await noSidewaysScroll(page);
  if (phone) await tapTargetsOk(page);
});

test("09 a card without a visual: Make a visual opens the maker; a draft opens again", async ({
  page,
}) => {
  const s = await setup(page);
  await page.goto(appUrl("/calendar?date=2026-12-04&card=k2"));
  const panel = page.getByRole("dialog", { name: /Holiday eating/ });
  await expect(panel.getByText("No visual yet")).toBeVisible();
  await expect(
    panel.getByText("Studio makes 4 options from this card, in OBU Health’s brand."),
  ).toBeVisible();
  await panel.getByRole("link", { name: "Make a visual" }).click();
  await expect(page).toHaveURL(/\/studio\/v-1$/);
  // A TikTok video gets a 9:16 cover: one slide, no strip.
  await expect(page.getByText(/TikTok video cover · Fri 4 Dec/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a slide" })).toHaveCount(0);
  // 4 Dec: back names the calendar, and returns to the same card.
  const back = page.getByRole("main").getByRole("link", { name: "Calendar", exact: true });
  await expect(back).toBeVisible();
  await back.click();
  await expect(page).toHaveURL(/\/calendar\?date=2026-12-04&card=k2$/);

  // Making a visual from the same card again opens the draft (no second Groq call).
  await page.goto(appUrl("/studio/new?card=k2"));
  await expect(page).toHaveURL(/\/studio\/v-1$/);
  expect(s.optionsCalls()).toBe(1);
  expect(s.visuals).toHaveLength(1);
});

test("19h the calendar shows the attached post on its card", async ({ page }, info) => {
  const s = await setup(page);
  test.skip(isPhone(page), "The month grid is for tablet and desktop (M07 lists days).");
  await ready(page, "/studio/new?card=k1");
  await expect(page).toHaveURL(/\/studio\/v-1$/);
  s.visuals[0].card_id = "k1";
  await ready(page, "/calendar?date=2026-12-01");
  const tile = page.getByRole("button", { name: /Myth vs fact: GLP-1 is a shortcut/ });
  await expect(tile.getByText(", visual attached")).toBeAttached();
  await expect(tile.getByRole("img")).toHaveCount(1);
  await expect(tile.getByRole("img")).toBeVisible();
  await settle(page);
  await expect(page.getByRole("group", { name: "Thursday 3 December" })).toHaveScreenshot(
    `studio-calendar-thumb-${info.project.name}.png`,
  );
});
