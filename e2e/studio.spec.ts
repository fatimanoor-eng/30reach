import { expect, test, type Page, type Route } from "@playwright/test";
import { appUrl, noSidewaysScroll, ready, signInAs, stubSupabase, tapTargetsOk } from "./helpers";

/*
 * Studio S2 (19a, 19b, 19i, 09, 19h, M27, M28a–c): Studio home, making a post from a calendar card (one
 * make-options call, stubbed), the maker (option pick, edit, auto-save), Versions and Restore, Attach to card,
 * then the card's Visual block on the calendar. In-memory `visuals`, `visual_versions` and `calendar_cards`;
 * nothing reaches Supabase or Groq.
 */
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
  await page.route("**/functions/v1/make-options**", (r) => {
    optionsCalls++;
    return r.fulfill(json({ text: TEXT }));
  });
  await page.route("**/functions/v1/check-claims**", (r) =>
    r.fulfill(json({ status: "clear", issues: [], hash: "x", checkedAt: NOW.toISOString() })),
  );
  return { saves, visuals, optionsCalls: () => optionsCalls };
}

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('[role="img"][aria-busy="true"]')).toHaveCount(0, { timeout: 10_000 });
}

test("19a / M27 Studio home: the week as a visual plan", async ({ page }, info) => {
  await setup(page);
  await ready(page, "/studio");
  await expect(page.getByRole("heading", { name: "Studio", level: 1 })).toBeVisible();
  await expect(page.getByText("30 – 6 December")).toBeVisible();
  await expect(page.getByText("0 posts · 0 layouts · 0 styles")).toBeVisible();
  await expect(page.getByRole("link", { name: /Needs a visual/ })).toHaveCount(2);
  await expect(page.getByText("Nothing made yet this month.", { exact: false })).toBeVisible();
  await noSidewaysScroll(page);
  if (isPhone(page)) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`studio-home-${info.project.name}.png`, { fullPage: true });
});

test("19b / M28 making a post: options, edit, versions, attach to card", async ({ page }, info) => {
  const s = await setup(page);
  const phone = isPhone(page);
  await ready(page, "/studio");
  await page
    .getByRole("link", { name: /Needs a visual/ })
    .first()
    .click();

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
  await page.getByRole("button", { name: "Versions" }).click();
  const drawer = page.getByRole("dialog", { name: "Versions" });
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
