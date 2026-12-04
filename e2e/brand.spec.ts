import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { noSidewaysScroll, ready, signInAs, stubSupabase, tapTargetsOk } from "./helpers";

/*
 * Brand B1 + B2 (Figma 18a–18g, 19e, M26). Every call is stubbed: brands (read), save_brand (RPC),
 * brand_assets, the brand-assets bucket, the clients row (rules), scan-site (mode brand). Google Fonts gets
 * an empty stylesheet (helpers), so previews use the fallback font.
 */
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});
const svg = (w: number, h: number, fill: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${fill}"/></svg>`;
const ICON = fileURLToPath(new URL("../public/icon-192.png", import.meta.url));

const at = { by: "00000000-0000-4000-8000-000000000001", at: "2026-11-26T10:00:00Z" };
const FULL = {
  client_id: "client-1",
  status: "ready",
  source: "manual",
  starter_look: null,
  palette: [
    { role: "text", hex: "#0B0B0C" },
    { role: "bg", hex: "#F4F1EA" },
    { role: "primary", hex: "#9DB0A0" },
    { role: "accent", hex: "#F2684F" },
    { role: "extra", hex: "#C9DDF0" },
  ],
  fonts: {
    heading: { family: "Fraunces", weight: 500 },
    body: { family: "Inter Tight", weight: 400 },
  },
  voice: {
    description:
      "Warm and straight-talking. Medically careful, never preachy. Speaks to people who have tried diets before and are tired of being judged.",
    traits: ["Warm", "Straight-talking", "Medically careful"],
    use: ["plan", "clinician", "real", "support", "steady"],
    avoid: ["miracle", "quick fix", "guaranteed", "cheat"],
    sample: "You don’t need more willpower. You need a plan that works with your body.",
  },
  pillars: [
    {
      id: "myth-busting",
      name: "Myth-busting",
      description: "Clearing up GLP-1 myths with clinicians.",
    },
    {
      id: "real-stories",
      name: "Real stories",
      description: "Members’ journeys, honest and slow.",
    },
    { id: "how-it-works", name: "How it works", description: "Plans, prices, what to expect." },
    {
      id: "everyday-tips",
      name: "Everyday tips",
      description: "Food, protein, sleep, small habits.",
    },
  ],
  confirmed: { look: at, voice: at, pillars: at },
  updated_at: "2026-11-26T10:00:00Z",
};

async function setup(
  page: Page,
  opts: {
    brand?: Record<string, unknown> | null;
    photos?: number;
    failLoad?: boolean;
    failSave?: boolean;
  } = {},
) {
  await stubSupabase(page);
  await signInAs(page);
  const saves: Record<string, unknown>[] = [];
  const clientPatches: Record<string, unknown>[] = [];
  const assetInserts: Record<string, unknown>[] = [];
  const uploads: string[] = [];
  let brand = opts.brand ?? null;
  const assets = Array.from({ length: opts.photos ?? 0 }, (_, i) => ({
    id: `p${i}`,
    kind: "photo",
    source: "upload",
    bucket: "brand-assets",
    path: `client-1/p${i}.webp`,
    width: 400,
    height: 400,
    alt: null,
    created_at: "2026-11-26T10:00:00Z",
  }));
  const tints = ["#DDD5C7", "#C6D3C8", "#EADFD2", "#CFD8E3", "#DCCFC4"];

  await page.route("**/rest/v1/brands**", (r) =>
    opts.failLoad
      ? r.fulfill(json({ message: "boom" }, 500))
      : r.fulfill(json(brand ? [brand] : [])),
  );
  await page.route("**/rest/v1/rpc/save_brand", (r) => {
    const body = r.request().postDataJSON() as Record<string, unknown>;
    saves.push(body);
    if (opts.failSave) return r.fulfill(json({ message: "boom" }, 500));
    const part = body.p_part as string;
    const value = body.p_value as Record<string, unknown> | null;
    const base = (brand ?? {
      ...FULL,
      status: "to_check",
      palette: [],
      fonts: {},
      voice: {},
      pillars: [],
      confirmed: {},
    }) as typeof FULL;
    const next = {
      ...base,
      ...(part === "look" ? { palette: value!.palette, fonts: value!.fonts } : {}),
      ...(part === "voice" ? { voice: value } : {}),
      ...(part === "pillars" ? { pillars: value } : {}),
      source: body.p_starter ? "starter" : base.source,
      starter_look: body.p_starter ?? (part === "look" ? null : base.starter_look),
      confirmed: { ...base.confirmed, [part]: at },
    };
    brand = next;
    return r.fulfill(json(next));
  });
  await page.route("**/rest/v1/brand_assets**", (r) => {
    if (r.request().method() === "POST") {
      assetInserts.push(r.request().postDataJSON() as Record<string, unknown>);
      return r.fulfill({ status: 201, body: "" });
    }
    return r.fulfill(json(assets));
  });
  await page.route("**/storage/v1/object/brand-assets/**", (r) => {
    uploads.push(
      decodeURIComponent(new URL(r.request().url()).pathname.split("/brand-assets/")[1]),
    );
    return r.fulfill(json({ Key: "x", Id: "x" }));
  });
  await page.route("**/storage/v1/object/sign/brand-assets**", (r) => {
    const req = r.request();
    if (req.method() === "POST") {
      const { paths } = req.postDataJSON() as { paths?: string[] };
      // One file (an uploaded font, 18j): { signedURL }.
      if (!paths) {
        const one = new URL(req.url()).pathname.split("/object/sign/brand-assets/")[1];
        return r.fulfill(json({ signedURL: `/object/sign/brand-assets/${one}?token=t` }));
      }
      return r.fulfill(
        json(
          paths.map((p) => ({
            path: p,
            signedURL: `/object/sign/brand-assets/${p}?token=t`,
            error: null,
          })),
        ),
      );
    }
    // The uploaded font file itself (not a real font: the browser falls back, as it should).
    if (/\/fonts\//.test(req.url())) return r.fulfill({ status: 404, body: "" });
    const i = Number(new URL(req.url()).pathname.match(/p(\d+)\.webp/)?.[1] ?? 0);
    return r.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: svg(40, 40, tints[i % tints.length]),
    });
  });
  // Rules save to the clients row (content_rules).
  await page.route("**/rest/v1/clients?id=**", (r) => {
    if (r.request().method() === "PATCH") {
      clientPatches.push(r.request().postDataJSON() as Record<string, unknown>);
      return r.fulfill({ status: 204, body: "" });
    }
    return r.fallback();
  });
  return {
    saves,
    clientPatches,
    assetInserts,
    uploads,
    setBrand: (b: Record<string, unknown> | null) => {
      brand = b;
    },
  };
}

test("18a not set up: two ways in; Find the brand says what it costs", async ({ page }, info) => {
  await setup(page);
  await ready(page, "/brand");
  await expect(page.getByRole("heading", { name: "Find OBU Health’s real brand" })).toBeVisible();
  await expect(
    page.getByText("Blip reads obuhealth.com and @obuhealth on Instagram"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Find the brand" })).toBeEnabled();
  await expect(page.getByText("About 3 credits", { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "Bold look" })).toBeVisible();
  await noSidewaysScroll(page);
  if (isPhone(page)) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`brand-setup-${info.project.name}.png`, { fullPage: true });
});

test("18f starter looks: arrows move, Enter uses the look; the page opens on it", async ({
  page,
}, info) => {
  const { saves } = await setup(page);
  await ready(page, "/brand");
  await page.getByRole("button", { name: "See all looks" }).click();
  const dialog = page.getByRole("dialog", { name: "Pick a starter look" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("radio")).toHaveCount(6);
  await expect(dialog.getByRole("radio", { name: /Clean/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  if (!isPhone(page))
    await expect(page).toHaveScreenshot(`brand-starter-looks-${info.project.name}.png`);
  await dialog.getByRole("radio", { name: /Clean/ }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByRole("radio", { name: /Warm/ })).toHaveAttribute("aria-checked", "true");
  await expect(dialog.getByText("Warm selected")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  expect(saves).toHaveLength(1);
  expect(saves[0]).toMatchObject({
    p_client: "client-1",
    p_part: "look",
    p_starter: "warm",
    p_value: {
      palette: [
        { role: "text", hex: "#2B2420" },
        { role: "bg", hex: "#F4F1EA" },
        { role: "accent", hex: "#E07A5F" },
      ],
      fonts: {
        heading: { family: "Fraunces", weight: 500 },
        body: { family: "Inter Tight", weight: 400 },
      },
    },
  });
  // The page opens on the brand (18i): the hero; no voice yet is a dashed box with one action (18j).
  await expect(page.getByRole("list", { name: "Colours" }).getByRole("listitem")).toHaveCount(3);
  const voice = page.getByRole("region", { name: "Voice" });
  await expect(voice.getByText("How do they sound?")).toBeVisible();
  await expect(voice.getByRole("button", { name: "Add voice" })).toBeVisible();
});

test("18i brand page, refined: a bento that shows the brand (phones stack the same tiles)", async ({
  page,
}, info) => {
  await setup(page, { brand: FULL, photos: 5 });
  await ready(page, "/brand");
  await expect(page.getByRole("heading", { name: "OBU Health", level: 2 })).toBeVisible();
  await expect(page.getByRole("list", { name: "Colours" }).getByRole("listitem")).toHaveCount(5);
  await expect(page.getByRole("list", { name: "Voice in a few words" })).toContainText("Warm");
  // Header: History · Scan again · Make a post (Studio).
  await expect(page.getByRole("link", { name: "Make a post" })).toHaveAttribute(
    "href",
    /\/studio$/,
  );
  // Voice: the sounds-like line and Use / Avoid chips; the long description is in the Edit drawer.
  const voice = page.getByRole("region", { name: "Voice" });
  await expect(voice.getByText("“You don’t need more willpower.", { exact: false })).toBeVisible();
  await expect(
    voice.getByRole("list", { name: "Words to avoid" }).getByRole("listitem"),
  ).toHaveCount(4);
  await expect(voice.getByText(/tired of being judged/)).toHaveCount(0);
  // Rules: short lines; Pillars: names; Photos: the grid with its count.
  await expect(
    page
      .getByRole("region", { name: "Rules" })
      .getByText("No before / after photos or guaranteed weight loss"),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Pillars" }).getByText("Myth-busting"),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Photos & assets" }).getByRole("img")).toHaveCount(
    5,
  );
  // No pull yet (18j): Next to competitors offers Refresh; Brand in action says when posts come.
  const next = page.getByRole("region", { name: "Next to competitors" });
  await expect(next.getByText("Shows after the first Refresh")).toBeVisible();
  await expect(next.getByRole("button", { name: "Refresh" })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Brand in action" }).getByText("No posts yet"),
  ).toBeVisible();
  await expect(page.getByRole("img", { name: /Sample post/ })).toHaveCount(0);
  await noSidewaysScroll(page);
  if (isPhone(page)) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`brand-page-${info.project.name}.png`, { fullPage: true });

  // Edit is an icon button with a tooltip; it opens the drawer with the long text.
  await voice.getByRole("button", { name: "Edit voice" }).click();
  await expect(page.getByRole("dialog", { name: "Edit voice" })).toBeVisible();
});

test("18e Edit look: live contrast, required colours, saves palette and fonts", async ({
  page,
}, info) => {
  const { saves } = await setup(page, { brand: FULL });
  await ready(page, "/brand");
  await page.getByRole("button", { name: "Edit look" }).click();
  const drawer = page.getByRole("dialog", { name: "Edit look" });
  await expect(drawer.getByLabel("Text colour, hex")).toHaveValue("#0B0B0C");
  await expect(drawer.getByText("AA on background ✓").first()).toBeVisible();
  // Coral on cream is too light for text: a calm note on Accent; Primary and Extra get none.
  await expect(drawer.getByText("For shapes, not text")).toBeVisible();
  await expect(drawer.getByText("AA on background ✓")).toHaveCount(1);
  if (!isPhone(page))
    await expect(drawer).toHaveScreenshot(`brand-edit-look-${info.project.name}.png`);
  await drawer.getByLabel("Text colour, hex").fill("#DDDDDD");
  await expect(drawer.getByText("Hard to read on background")).toBeVisible();

  await drawer.getByLabel("Text colour, hex").fill("");
  await expect(drawer.getByRole("button", { name: "Save look" })).toBeDisabled();
  await expect(drawer.getByRole("alert")).toHaveText("A text colour is needed.");
  await drawer.getByLabel("Text colour, hex").fill("#1a1a1a");
  await drawer.getByLabel("Extra colour, hex").fill("");
  await drawer.getByLabel("Headings font").selectOption("Playfair Display");
  await drawer.getByLabel("Headings weight").selectOption("600");
  await drawer.getByRole("button", { name: "Save look" }).click();
  await expect(drawer).toBeHidden();
  expect(saves.at(-1)).toMatchObject({
    p_part: "look",
    p_starter: null,
    p_value: {
      palette: [
        { role: "text", hex: "#1A1A1A" },
        { role: "bg", hex: "#F4F1EA" },
        { role: "primary", hex: "#9DB0A0" },
        { role: "accent", hex: "#F2684F" },
      ],
      fonts: {
        heading: { family: "Playfair Display", weight: 600 },
        body: { family: "Inter Tight", weight: 400 },
      },
    },
  });
});

test("Edit voice and pillars save their part", async ({ page }) => {
  const { saves } = await setup(page, {
    brand: { ...FULL, voice: {}, pillars: [], confirmed: { look: at } },
  });
  await ready(page, "/brand");
  // 18i: the tiles are on the page at every size (phones stack them).
  await page.getByRole("button", { name: "Add voice" }).click();
  const voice = page.getByRole("dialog", { name: "Edit voice" });
  await voice.getByLabel("How they sound").fill("Warm and straight-talking.");
  await voice.getByLabel("In three words").fill("Warm, Straight-talking");
  await voice.getByLabel("Words we avoid").fill("miracle; quick fix, Miracle");
  await voice.getByLabel("Sounds like").fill("“You need a plan.”");
  await voice.getByRole("button", { name: "Save voice" }).click();
  await expect(voice).toBeHidden();
  expect(saves.at(-1)).toEqual({
    p_client: "client-1",
    p_part: "voice",
    p_starter: null,
    p_value: {
      description: "Warm and straight-talking.",
      traits: ["Warm", "Straight-talking"],
      use: [],
      avoid: ["miracle", "quick fix"],
      sample: "You need a plan.",
    },
  });
  await page.getByRole("button", { name: "Add pillars" }).click();
  const pillars = page.getByRole("dialog", { name: "Edit pillars" });
  await pillars.getByLabel("Name").first().fill("Myth-busting");
  await pillars.getByRole("button", { name: "Add a pillar" }).click();
  await pillars.getByLabel("Name").nth(1).fill("Real stories");
  await pillars.getByRole("button", { name: "Move pillar 2 up" }).click();
  await pillars.getByRole("button", { name: "Save pillars" }).click();
  await expect(pillars).toBeHidden();
  expect(saves.at(-1)).toMatchObject({
    p_part: "pillars",
    p_value: [
      { id: "real-stories", name: "Real stories", description: "" },
      { id: "myth-busting", name: "Myth-busting", description: "" },
    ],
  });
});

test("a failed save keeps the drawer open and says so", async ({ page }) => {
  await setup(page, { brand: FULL, failSave: true });
  await ready(page, "/brand");
  await page.getByRole("button", { name: "Edit look" }).click();
  const drawer = page.getByRole("dialog", { name: "Edit look" });
  await drawer.getByRole("button", { name: "Save look" }).click();
  await expect(drawer.getByRole("alert")).toHaveText("Couldn’t save the look. Please try again.");
  await expect(drawer).toBeVisible();
});

test("Rules: Add rule saves to the client's rules; Done confirms them", async ({ page }) => {
  const { saves, clientPatches } = await setup(page, { brand: FULL });
  await ready(page, "/brand");
  // 18i: Add rule is an icon button (tooltip) on the Rules tile.
  await page
    .getByRole("region", { name: "Rules" })
    .getByRole("button", { name: "Add rule" })
    .click();
  const drawer = page.getByRole("dialog", { name: "Rules", exact: true }).last();
  await drawer.getByLabel("Rule").fill("No promises of guaranteed results");
  await drawer.getByRole("button", { name: "Add rule" }).click();
  await expect.poll(() => clientPatches.length).toBe(1);
  const rules = clientPatches[0].content_rules as { rule: string; source: string }[];
  expect(rules).toHaveLength(3);
  expect(rules[2]).toMatchObject({ rule: "No promises of guaranteed results", source: "team" });
  await drawer.getByRole("button", { name: "Done" }).click();
  await expect.poll(() => saves.at(-1)?.p_part).toBe("rules");
});

test("Photos: upload compresses and records it; 24 is the most", async ({ page }) => {
  const { uploads, assetInserts } = await setup(page, { brand: FULL, photos: 2 });
  await ready(page, "/brand");
  // 18i: the tile shows the photos; the drawer (pencil) uploads, removes and fetches the logo.
  await page.getByRole("button", { name: "Manage photos and logos" }).click();
  const scope = page.getByRole("dialog", { name: "Photos & assets" });
  await scope.locator('input[type="file"][multiple]').setInputFiles(ICON);
  await expect.poll(() => assetInserts.length).toBe(1);
  expect(uploads[0]).toMatch(/^client-1\/[0-9a-f-]{36}\.(webp|jpg)$/);
  expect(assetInserts[0]).toMatchObject({
    client_id: "client-1",
    kind: "photo",
    bucket: "brand-assets",
  });
});

test("Photos: the 24-photo limit is explained", async ({ page }) => {
  await setup(page, { brand: FULL, photos: 24 });
  await ready(page, "/brand");
  await expect(page.getByRole("region", { name: "Photos & assets" })).toContainText("· 24");
  await page.getByRole("button", { name: "Manage photos and logos" }).click();
  const scope = page.getByRole("dialog", { name: "Photos & assets" });
  await expect(scope.locator('input[type="file"][multiple]')).toBeDisabled();
  await expect(scope.getByText("24 photos · 0 logos")).toBeVisible();
});

test("a failed load offers Try again", async ({ page }) => {
  await setup(page, { failLoad: true });
  await ready(page, "/brand");
  await expect(page.getByText("Couldn’t load the brand")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("Brand is in the nav (Create) and under More on phones", async ({ page }) => {
  await setup(page);
  await ready(page, isPhone(page) ? "/more" : "/overview");
  await page
    .getByRole("link", { name: /^Brand/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/c\/obu-health\/brand$/);
  await expect(page.getByRole("heading", { name: "Brand", level: 1 })).toBeVisible();
});

// ───────────────────────────────────────────── B2: Find the brand

const SCANNED = {
  ...FULL,
  status: "to_check",
  source: "scan",
  confirmed: {},
  scan: {
    sources: { website: "obuhealth.com", instagram: "obuhealth" },
    steps: { site: "done", voice: "done", photos: "done" },
    found: { logos: 3, colours: 5, fonts: ["Fraunces", "Inter Tight"], pillars: 4, photos: 12 },
    credits: 3,
    problems: [],
    finished_at: "2026-11-26T10:00:00Z",
  },
};

type StepReply = { status?: number; body: Record<string, unknown> };

/**
 * scan-site (mode brand), step by step. `replies[step]` answers that step (default: done); `hold` keeps
 * a step waiting until released, so the checklist can be seen mid-scan. The brand row follows along.
 */
async function stubScan(
  page: Page,
  setBrand: (b: Record<string, unknown> | null) => void,
  o: { replies?: Partial<Record<string, StepReply[]>>; hold?: string } = {},
) {
  const calls: string[] = [];
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  const found = { logos: 3, colours: 5, fonts: ["Fraunces", "Inter Tight"] };
  const scanning = (steps: Record<string, string>) => ({
    ...SCANNED,
    status: "scanning",
    scan: { ...SCANNED.scan, steps, finished_at: undefined },
  });
  await page.route("**/functions/v1/scan-site", async (r) => {
    const body = r.request().postDataJSON() as { mode: string; step: string; clientId: string };
    // Design DNA (2 Dec): written in the background after a scan; not part of these checks.
    if (body.mode === "dna") return r.fulfill(json({ error: "ai_unavailable" }, 502));
    expect(body).toMatchObject({ mode: "brand", clientId: "client-1" });
    calls.push(body.step);
    const queued = o.replies?.[body.step]?.shift();
    if (o.hold === body.step) await held;
    if (queued) return r.fulfill(json(queued.body, queued.status ?? 200));
    if (body.step === "site") {
      setBrand(scanning({ site: "done" }));
      return r.fulfill(
        json({ status: "ok", step: "site", credits: 1, found, steps: { site: "done" } }),
      );
    }
    if (body.step === "voice") {
      setBrand(scanning({ site: "done", voice: "done" }));
      return r.fulfill(
        json({
          status: "ok",
          step: "voice",
          found: { ...found, pillars: 4 },
          steps: { voice: "done" },
        }),
      );
    }
    if (body.step === "photos") {
      setBrand(scanning({ site: "done", voice: "done", photos: "done" }));
      return r.fulfill(
        json({
          status: "ok",
          step: "photos",
          credits: 2,
          found: { photos: 12 },
          steps: { photos: "done" },
        }),
      );
    }
    setBrand(SCANNED);
    return r.fulfill(json({ status: "ok", step: "finish", credits: 3, problems: [] }));
  });
  return { calls, release };
}

test("18b finding the brand: live checklist, then 18d check what Blip found", async ({
  page,
}, info) => {
  const { setBrand, saves } = await setup(page, { photos: 5 });
  const scan = await stubScan(page, setBrand, { hold: "voice" });
  await ready(page, "/brand");
  await page.getByRole("button", { name: "Find the brand" }).click();

  const dialog = page.getByRole("dialog", { name: "Blip’s reading OBU Health’s brand…" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("obuhealth.com and @obuhealth on Instagram")).toBeVisible();
  const list = dialog.getByRole("list", { name: "What Blip is finding" });
  await expect(list.getByRole("listitem").nth(0)).toContainText("Logo: done3 versions");
  await expect(list.getByRole("listitem").nth(2)).toContainText("Fraunces, Inter Tight");
  await expect(list.getByRole("listitem").nth(3)).toContainText("Voice: in progressWriting…");
  await expect(list.getByRole("listitem").nth(4)).toContainText("Next");
  await expect(dialog.getByText("1 of about 3 credits used")).toBeVisible();
  await expect(page).toHaveScreenshot(`brand-finding-${info.project.name}.png`);

  // Keep working: the card goes, the page shows the scan is still going.
  await dialog.getByRole("button", { name: "Keep working" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Blip’s reading OBU Health’s brand…" }),
  ).toBeVisible();
  scan.release();

  await expect(page.getByText("Blip found OBU Health’s brand 🎉")).toBeVisible();
  expect(scan.calls).toEqual(["site", "voice", "photos", "finish"]);
  await expect(page.getByRole("heading", { name: "Check what Blip found" })).toBeVisible();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await noSidewaysScroll(page);
  if (isPhone(page)) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`brand-check-${info.project.name}.png`, { fullPage: true });

  // Looks right on one part, then Confirm all for the rest.
  // The Voice tile's own button (18i: Fix / Looks right in place of the Edit icon).
  await page
    .getByRole("region", { name: "Voice" })
    .getByRole("button", { name: "Looks right" })
    .click();
  await expect.poll(() => saves.at(-1)?.p_part).toBe("voice");
  await page.getByRole("button", { name: "Confirm all" }).click();
  await expect(page.getByRole("heading", { name: "Check what Blip found" })).toBeHidden();
  expect(new Set(saves.map((x) => x.p_part))).toEqual(
    new Set(["look", "voice", "pillars", "rules"]),
  );
  // Confirmed as found: the look goes back unchanged.
  expect(saves.find((x) => x.p_part === "look")).toMatchObject({
    p_value: { palette: SCANNED.palette, fonts: SCANNED.fonts },
  });
});

test("18g scan with problems: a calm bar, each fix where it belongs", async ({ page }, info) => {
  const brand = {
    ...SCANNED,
    fonts: {
      heading: { family: "Inter", weight: 500, original: "Gilroy" },
      body: { family: "Inter Tight", weight: 400 },
    },
    confirmed: { look: at, voice: at, pillars: at, rules: at },
    status: "ready",
    scan: {
      ...SCANNED.scan,
      steps: { site: "done", voice: "done", photos: "failed" },
      problems: [
        { part: "photos", reason: "blocked" },
        { part: "font", role: "heading", original: "Gilroy" },
      ],
    },
  };
  const { setBrand } = await setup(page, { brand });
  const scan = await stubScan(page, setBrand, {
    replies: {
      photos: [{ status: 409, body: { error: "low_credits", remaining: 2 } }],
    },
  });
  await ready(page, "/brand");
  await expect(
    page.getByRole("heading", { name: "Blip found most of it. 2 things need you." }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Instagram blocked the visit, so there are no photos yet. Their font isn’t free, so pick one.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Check what Blip found" })).toBeHidden();
  // 18j: the closest free match, a note, Pick another / Upload their font.
  await expect(
    page.getByText("Their font, Gilroy, isn’t free. Using the closest free match."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Pick another" })).toBeVisible();
  await expect(page.getByText("Upload their font")).toBeVisible();
  const photos = page.getByRole("region", { name: "Photos & assets" });
  await expect(photos.getByText("No photos yet")).toBeVisible();
  await expect(photos.getByText("Instagram blocked the visit.")).toBeVisible();
  await expect(photos.getByText("Upload photos")).toBeVisible();
  await noSidewaysScroll(page);
  if (isPhone(page)) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`brand-problems-${info.project.name}.png`, {
    fullPage: true,
  });

  // Try Instagram again: not enough credits → said in plain words.
  await page.getByRole("button", { name: "Try Instagram again" }).click();
  await expect(
    page.getByText("Only 2 Firecrawl credits left this month, so Blip can’t scan now.").first(),
  ).toBeVisible();
  expect(scan.calls).toEqual(["photos"]);

  // The font fix opens Edit look.
  await page.getByRole("button", { name: "Pick another" }).click();
  await expect(page.getByRole("dialog", { name: "Edit look" })).toBeVisible();
});

test("18j fonts: upload their font when it isn't free; none found offers a pick or a starter look", async ({
  page,
}) => {
  const brand = {
    ...FULL,
    fonts: { heading: { family: "Inter", weight: 500, original: "Gilroy" }, body: FULL.fonts.body },
  };
  const { saves, uploads, assetInserts } = await setup(page, { brand });
  await ready(page, "/brand");
  await expect(page.getByText("Inter · Headings")).toBeVisible();
  // A wrong file type says what works and uploads nothing.
  const input = page.locator('input[type="file"][accept=".woff2,.woff,.ttf,.otf"]');
  await input.setInputFiles({
    name: "gilroy.zip",
    mimeType: "application/zip",
    buffer: Buffer.from("x"),
  });
  await expect(page.getByText("Use a .woff2, .woff, .ttf or .otf file.")).toBeVisible();
  expect(uploads).toHaveLength(0);
  await input.setInputFiles({
    name: "Gilroy-Bold.woff2",
    mimeType: "font/woff2",
    buffer: Buffer.from("wOF2"),
  });
  await expect.poll(() => assetInserts.length).toBe(1);
  expect(assetInserts[0]).toMatchObject({
    kind: "font",
    bucket: "brand-assets",
    client_id: "client-1",
  });
  expect(uploads[0]).toMatch(/client-1\/fonts\/[0-9a-f-]{36}\.woff2/);
  await expect.poll(() => saves.at(-1)?.p_part).toBe("look");
  const fonts = (saves.at(-1)!.p_value as { fonts: Record<string, Record<string, unknown>> }).fonts;
  expect(fonts.heading).toMatchObject({ family: "Gilroy", weight: 500 });
  expect(String(fonts.heading.file)).toMatch(/^client-1\/fonts\/[0-9a-f-]{36}\.woff2$/);
  expect(fonts.heading.original).toBeUndefined();
  expect(fonts.body).toMatchObject({ family: "Inter Tight", weight: 400 });
});

test("18j fonts: none found offers Pick a font or a starter look", async ({ page }) => {
  await setup(page, { brand: { ...FULL, fonts: {} } });
  await ready(page, "/brand");
  await expect(page.getByText("No font found on their site")).toBeVisible();
  await page.getByRole("button", { name: "Use a starter look" }).click();
  await expect(page.getByRole("dialog", { name: "Pick a starter look" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Pick a font" }).click();
  await expect(page.getByRole("dialog", { name: "Edit look" })).toBeVisible();
});

test("a failed step says why; Try again carries on from it", async ({ page }) => {
  const { setBrand } = await setup(page);
  const scan = await stubScan(page, setBrand, {
    replies: { voice: [{ status: 429, body: { error: "rate_limited", retryAfter: 30 } }] },
  });
  await ready(page, "/brand");
  await page.getByRole("button", { name: "Find the brand" }).click();
  const dialog = page.getByRole("dialog", { name: "Finding OBU Health’s brand stopped" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveText("Firecrawl is busy. Try again in a minute.");
  await expect(dialog.getByRole("listitem").nth(0)).toContainText("done");
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Blip found OBU Health’s brand 🎉")).toBeVisible();
  expect(scan.calls).toEqual(["site", "voice", "voice", "photos", "finish"]);
});

test("a scan that stopped part way: Carry on skips what's done", async ({ page }) => {
  const { setBrand } = await setup(page, {
    brand: {
      ...SCANNED,
      status: "scanning",
      scan: { ...SCANNED.scan, steps: { site: "done" }, finished_at: undefined },
    },
  });
  const scan = await stubScan(page, setBrand);
  await ready(page, "/brand");
  await expect(
    page.getByRole("heading", { name: "Finding the brand stopped part way" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Carry on" }).click();
  await expect(page.getByRole("heading", { name: "Check what Blip found" })).toBeVisible();
  expect(scan.calls).toEqual(["voice", "photos", "finish"]);
});

test("19e Studio before the brand is ready: a soft block", async ({ page }, info) => {
  const { setBrand } = await setup(page);
  await ready(page, "/studio");
  await expect(page.getByRole("heading", { name: "Studio", level: 1 })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Set up OBU Health’s brand first" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Studio makes posts in OBU Health’s colours, fonts and voice. It takes Blip about a minute to find them.",
    ),
  ).toBeVisible();
  await noSidewaysScroll(page);
  if (isPhone(page)) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`studio-not-ready-${info.project.name}.png`, {
    fullPage: true,
  });

  // Scanned but not confirmed: "Check the brand".
  setBrand(SCANNED);
  await page.reload();
  await page.getByRole("button", { name: "Check the brand" }).click();
  await expect(page).toHaveURL(/\/c\/obu-health\/brand$/);
  await expect(page.getByRole("heading", { name: "Check what Blip found" })).toBeVisible();
});

test("Studio is in the nav (Create) and under More on phones", async ({ page }) => {
  await setup(page, { brand: FULL });
  await ready(page, isPhone(page) ? "/more" : "/overview");
  await page
    .getByRole("link", { name: /^Studio/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/c\/obu-health\/studio$/);
  // Look + Voice confirmed: Studio opens as a conversation with Blip (19m).
  await expect(
    page.getByRole("heading", { name: /What are we making for OBU Health today/ }),
  ).toBeVisible();
});

// ───────────────────────────────────────────── B3: Scan again, what changed, history

const READY = {
  ...SCANNED,
  status: "ready",
  confirmed: { look: at, voice: at, pillars: at, rules: at },
  pending: null,
};
const CHANGES = [
  {
    id: "logo",
    old: null,
    path: "client-1/pending-logo-1.svg",
    hash: "a".repeat(64),
    bytes: 900,
  },
  { id: "colour:accent", role: "accent", old: "#F2684F", new: "#E5501E" },
  {
    id: "photos",
    items: [1, 2, 3, 4].map((i) => ({
      path: `client-1/pending-ig-${i}.jpg`,
      hash: String(i).repeat(64),
      bytes: 1000,
      type: "image/jpeg",
    })),
  },
];
const WAITING = {
  ...READY,
  pending: {
    by: at.by,
    started_at: "2026-12-01T09:00:00Z",
    finished_at: "2026-12-01T09:01:00Z",
    sources: { website: "obuhealth.com", instagram: "obuhealth" },
    steps: { site: "done", voice: "same", photos: "done" },
    credits: 3,
    changes: CHANGES,
    problems: [],
  },
};

/** scan-site with rescan: true. The brand row follows along; `finish` leaves `changes` waiting. */
async function stubRescan(
  page: Page,
  setBrand: (b: Record<string, unknown> | null) => void,
  o: { changes?: unknown[] } = {},
) {
  const calls: { step: string; use?: string[] }[] = [];
  const changes = o.changes ?? CHANGES;
  const running = (steps: Record<string, string>) => ({
    ...READY,
    pending: { ...WAITING.pending, finished_at: undefined, steps, changes: [] },
  });
  await page.route("**/functions/v1/scan-site", async (r) => {
    const body = r.request().postDataJSON() as {
      mode?: string;
      rescan?: boolean;
      step: string;
      use?: string[];
    };
    if (body.mode === "dna") return r.fulfill(json({ error: "ai_unavailable" }, 502));
    expect(body.rescan).toBe(true);
    calls.push({ step: body.step, ...(body.use ? { use: body.use } : {}) });
    const ok = (extra: Record<string, unknown>) =>
      r.fulfill(json({ status: "ok", step: body.step, found: {}, ...extra }));
    if (body.step === "site") {
      setBrand(running({ site: "done" }));
      return ok({ credits: 1, steps: { site: "done" }, changes: 2 });
    }
    if (body.step === "voice") {
      setBrand(running({ site: "done", voice: "same" }));
      return ok({ credits: 0, steps: { voice: "same" } });
    }
    if (body.step === "photos") {
      setBrand(running({ site: "done", voice: "same", photos: "done" }));
      return ok({ credits: 2, steps: { photos: "done" } });
    }
    if (body.step === "finish") {
      setBrand(changes.length ? { ...WAITING, pending: { ...WAITING.pending, changes } } : READY);
      return ok({ credits: 3, changes: changes.length });
    }
    if (body.step === "discard") {
      setBrand(READY);
      return ok({});
    }
    // apply
    const used = CHANGES.filter((c) => body.use!.includes(c.id));
    setBrand({ ...READY, pending: null });
    const label = (c: (typeof CHANGES)[number]) =>
      c.id === "photos" ? "4 photos" : c.id === "logo" ? "logo" : "accent colour";
    return ok({
      applied: used.map(label),
      kept: CHANGES.filter((c) => !body.use!.includes(c.id)).map(label),
    });
  });
  await page.route("**/storage/v1/object/sign/client-logos**", (r) => {
    const req = r.request();
    if (req.method() === "POST") {
      const { paths } = req.postDataJSON() as { paths: string[] };
      return r.fulfill(
        json(
          paths.map((p) => ({
            path: p,
            signedURL: `/object/sign/client-logos/${p}?token=t`,
            error: null,
          })),
        ),
      );
    }
    return r.fulfill({ status: 200, contentType: "image/svg+xml", body: svg(60, 30, "#E5501E") });
  });
  return calls;
}

test("Scan again: asks first, checks, then 18h shows only what changed", async ({ page }, info) => {
  const { setBrand } = await setup(page, { brand: READY, photos: 5 });
  const calls = await stubRescan(page, setBrand);
  await ready(page, "/brand");
  await page.getByRole("button", { name: "Scan again" }).click();
  const ask = page.getByRole("dialog", { name: "Scan obuhealth.com again?" });
  await expect(
    ask.getByText(
      "Blip reads the website and Instagram again (about 3 credits). Nothing changes until you pick what to use.",
    ),
  ).toBeVisible();
  await ask.getByRole("button", { name: "Scan again" }).click();

  const review = page.getByRole("dialog", { name: "OBU Health’s brand changed a little" });
  await expect(review).toBeVisible();
  expect(calls.map((c) => c.step)).toEqual(["site", "voice", "photos", "finish"]);
  const rows = review.getByRole("list", { name: "What changed" }).getByRole("listitem");
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(1)).toContainText("#F2684F");
  await expect(rows.nth(1)).toContainText("#E5501E");
  await expect(rows.nth(2)).toContainText("4 new photos");
  await expect(rows.nth(3)).toContainText("FontsNo change");
  await expect(rows.nth(4)).toContainText("VoiceNo change");
  await expect(review.getByRole("button", { name: "Apply 3 changes" })).toBeVisible();
  await expect(review.getByText("Posts already made keep their old look")).toBeVisible();
  await expect(review.getByRole("img", { name: "The new logo" })).toBeVisible();
  await expect(page).toHaveScreenshot(`brand-what-changed-${info.project.name}.png`);

  // Keep the photos, use the rest.
  await review
    .getByRole("radiogroup", { name: "Photos: keep or use new" })
    .getByRole("radio", { name: "Keep" })
    .click();
  await review.getByRole("button", { name: "Apply 2 changes" }).click();
  await expect(review).toBeHidden();
  expect(calls.at(-1)).toEqual({ step: "apply", use: ["logo", "colour:accent"] });
  await expect(page.getByText("Used the new logo and accent colour")).toBeVisible();
});

test("18h closed: a calm bar keeps the changes waiting; Keep everything uses none", async ({
  page,
}) => {
  const { setBrand } = await setup(page, { brand: WAITING });
  const calls = await stubRescan(page, setBrand);
  await ready(page, "/brand");
  const review = page.getByRole("dialog", { name: "OBU Health’s brand changed a little" });
  await expect(review).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(review).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "3 changes from the new scan are waiting" }),
  ).toBeVisible();
  // Scan again while changes wait opens them instead of spending credits.
  await page.getByRole("button", { name: "Scan again" }).click();
  await expect(review).toBeVisible();
  await review.getByRole("button", { name: "Keep everything" }).click();
  await expect(review).toBeHidden();
  expect(calls).toEqual([{ step: "apply", use: [] }]);
  await expect(page.getByText("Kept the brand as it was")).toBeVisible();
});

test("Scan again with nothing changed says so", async ({ page }) => {
  const { setBrand } = await setup(page, { brand: READY });
  await stubRescan(page, setBrand, { changes: [] });
  await ready(page, "/brand");
  await page.getByRole("button", { name: "Scan again" }).click();
  await page
    .getByRole("dialog", { name: "Scan obuhealth.com again?" })
    .getByRole("button", { name: "Scan again" })
    .click();
  await expect(page.getByText("Nothing’s changed")).toBeVisible();
  await expect(page.getByRole("dialog", { name: /changed a little/ })).toBeHidden();
});

test("a re-scan that stopped part way: Carry on, or Drop it", async ({ page }) => {
  const stopped = {
    ...READY,
    pending: { ...WAITING.pending, finished_at: undefined, steps: { site: "done" }, changes: [] },
  };
  const { setBrand } = await setup(page, { brand: stopped });
  const calls = await stubRescan(page, setBrand);
  await ready(page, "/brand");
  await expect(page.getByRole("heading", { name: "Scan again stopped part way" })).toBeVisible();
  await page.getByRole("button", { name: "Drop it" }).click();
  await expect(page.getByRole("heading", { name: "Scan again stopped part way" })).toBeHidden();
  expect(calls.map((c) => c.step)).toEqual(["discard"]);

  setBrand(stopped);
  await page.reload();
  await page.getByRole("button", { name: "Carry on" }).click();
  await expect(
    page.getByRole("dialog", { name: "OBU Health’s brand changed a little" }),
  ).toBeVisible();
  expect(calls.map((c) => c.step)).toEqual(["discard", "voice", "photos", "finish"]);
});

test("History: who changed what, newest first", async ({ page }, info) => {
  await setup(page, { brand: READY });
  const who = { full_name: "Fatima Noor" };
  await page.route("**/rest/v1/brand_events**", (r) =>
    r.fulfill(
      json([
        {
          id: 5,
          kind: "apply_changes",
          parts: ["look"],
          detail: { applied: ["logo", "accent colour"], kept: ["4 photos"], credits: 3 },
          created_at: "2026-12-01T09:05:00Z",
          actor: who,
        },
        {
          id: 4,
          kind: "scan",
          parts: [],
          detail: { again: true, changes: 0, credits: 1 },
          created_at: "2026-11-30T15:20:00Z",
          actor: { full_name: "Ryan Lee" },
        },
        {
          id: 3,
          kind: "confirm",
          parts: ["voice", "rules"],
          detail: null,
          created_at: "2026-11-27T11:00:00Z",
          actor: who,
        },
        {
          id: 2,
          kind: "edit",
          parts: ["look"],
          detail: null,
          created_at: "2026-11-26T12:00:00Z",
          actor: who,
        },
        {
          id: 1,
          kind: "scan",
          parts: ["look", "voice", "pillars"],
          detail: null,
          created_at: "2026-11-26T10:00:00Z",
          actor: null,
        },
      ]),
    ),
  );
  await ready(page, "/brand");
  await page.getByRole("button", { name: "History" }).click();
  const drawer = page.getByRole("dialog", { name: "Brand history" });
  await expect(drawer.getByRole("listitem")).toHaveCount(5);
  await expect(drawer.getByText("Fatima used the new logo and accent colour")).toBeVisible();
  await expect(drawer.getByText("Kept: 4 photos")).toBeVisible();
  await expect(drawer.getByText("Ryan scanned again: nothing had changed")).toBeVisible();
  await expect(drawer.getByText("Fatima confirmed the voice and rules")).toBeVisible();
  await expect(drawer.getByText("Someone found the brand with a scan")).toBeVisible();
  if (!isPhone(page))
    await expect(drawer).toHaveScreenshot(`brand-history-${info.project.name}.png`);
});

// ───────────────────────────────────────────── B4: Next to competitors + pillar stats

/** A solid-colour PNG (so the browser reads real colours from "thumbnails"). */
function solidPng(rgb: [number, number, number], size = 8): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(size).fill(rgb).flat())]);
  const raw = Buffer.concat(Array(size).fill(row));
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const PULL = { id: "pull-1", started_at: "2026-11-26T10:00:00Z", status: "done", carried: null };
const COLOURS: Record<string, [number, number, number]> = {
  "c-hims": [20, 40, 90],
  "c-ww": [40, 60, 200],
  "c-lifemd": [250, 250, 250],
};
const LOOK = {
  pull_id: "pull-1",
  brands: [
    {
      key: "client",
      name: "OBU Health",
      palette: [],
      colours: "sage + coral",
      style: "warm real photos",
    },
    {
      key: "c-hims",
      name: "Hims",
      palette: ["#14285A", "#FFFFFF", "#3E6EA8"],
      colours: "navy + white",
      style: "studio product shots",
    },
    {
      key: "c-ww",
      name: "WeightWatchers",
      palette: ["#283CC8", "#FFFFFF", "#F6C343"],
      colours: "blue + white",
      style: "food photos",
    },
    {
      key: "c-lifemd",
      name: "LifeMD",
      palette: ["#FAFAFA", "#1665B0", "#9CC3EA"],
      colours: "white + blue",
      style: "doctor portraits",
    },
  ],
  note: "Hims, WeightWatchers and LifeMD all look blue and white. OBU Health’s sage and coral stand out, so keep them.",
  pillars: [
    {
      id: "myth-busting",
      name: "Myth-busting",
      share: 34,
      posts: 17,
      format: "Carousels",
      multiple: 2.1,
    },
    {
      id: "real-stories",
      name: "Real stories",
      share: 26,
      posts: 13,
      format: "Reels",
      multiple: 1.6,
    },
    {
      id: "how-it-works",
      name: "How it works",
      share: 22,
      posts: 11,
      format: "Carousels",
      multiple: 1.3,
    },
    {
      id: "everyday-tips",
      name: "Everyday tips",
      share: 18,
      posts: 9,
      format: null,
      multiple: null,
    },
  ],
  pillars_key:
    "myth-busting:myth-busting|real-stories:real stories|how-it-works:how it works|everyday-tips:everyday tips",
  missing: [],
  updated_at: "2026-11-26T10:05:00Z",
};

/** A latest pull with posts (3 competitors with pictures), thumbnails, pull_looks and brand-insights. */
async function stubLooks(
  page: Page,
  o: { look?: Record<string, unknown> | null; replies?: { status: number; body: unknown }[] } = {},
) {
  let look = o.look ?? null;
  const calls: Record<string, unknown>[] = [];
  await page.route("**/rest/v1/pulls**", (r) =>
    r.fulfill(json(r.request().url().includes("status=eq.running") ? null : [PULL])),
  );
  const posts = Object.keys(COLOURS).flatMap((c) =>
    [0, 1, 2].map((i) => ({
      id: `${c}-p${i}`,
      competitor_id: c,
      platform: "instagram",
      external_id: `${c}-${i}`,
      url: "https://instagram.com/p/x",
      posted_at: "2026-11-20T10:00:00Z",
      format: i ? "carousel" : "reel",
      caption: `Caption ${i} from ${c}`,
      hashtags: [],
      likes: 100 - i,
      comments: 5,
      views: null,
      shares: null,
      counts_hidden: false,
      thumbnail_path: `client-1/pull-1/${c}-p${i}.png`,
      duration_seconds: null,
    })),
  );
  await page.route("**/rest/v1/posts**", (r) =>
    r.fulfill(json(r.request().url().includes("pull_id=eq.pull-1") ? posts : [])),
  );
  await page.route("**/storage/v1/object/sign/post-thumbs**", (r) => {
    const req = r.request();
    if (req.method() === "POST") {
      const { paths } = req.postDataJSON() as { paths: string[] };
      return r.fulfill(
        json(
          paths.map((p) => ({
            path: p,
            signedURL: `/object/sign/post-thumbs/${p}?token=t`,
            error: null,
          })),
        ),
      );
    }
    const c = Object.keys(COLOURS).find((k) => req.url().includes(k)) ?? "c-hims";
    return r.fulfill({ status: 200, contentType: "image/png", body: solidPng(COLOURS[c]) });
  });
  // Brand photos as real pictures (the browser can't read colours from the SVG stand-ins).
  await page.route("**/storage/v1/object/sign/brand-assets**", (r) => {
    const req = r.request();
    if (req.method() === "POST") {
      const { paths } = req.postDataJSON() as { paths: string[] };
      return r.fulfill(
        json(
          paths.map((p) => ({
            path: p,
            signedURL: `/object/sign/brand-assets/${p}?token=t`,
            error: null,
          })),
        ),
      );
    }
    return r.fulfill({ status: 200, contentType: "image/png", body: solidPng([157, 176, 160]) });
  });
  await page.route("**/rest/v1/pull_looks**", (r) => r.fulfill(json(look)));
  await page.route("**/functions/v1/brand-insights", (r) => {
    calls.push(r.request().postDataJSON() as Record<string, unknown>);
    const next = o.replies?.shift();
    if (next) return r.fulfill(json(next.body, next.status));
    look = LOOK;
    return r.fulfill(json({ look: LOOK }));
  });
  return calls;
}

test("Brand in action (3 Dec): the client's own posts from the latest pull, best first", async ({
  page,
}) => {
  await setup(page, { brand: FULL, photos: 5 });
  await stubLooks(page);
  await page.route("**/rest/v1/competitors**", (r) =>
    r.fulfill(
      json([
        {
          id: "c-self",
          name: "OBU Health",
          initials: "OB",
          is_self: true,
          instagram_handle: "obu",
        },
        { id: "c-hims", name: "Hims", initials: "Hi", instagram_handle: "hims" },
      ]),
    ),
  );
  const own = (id: string, likes: number) => ({
    id,
    competitor_id: "c-self",
    platform: "instagram",
    external_id: id,
    url: `https://instagram.com/p/${id}`,
    posted_at: "2026-11-24T10:00:00Z",
    format: "image",
    caption: `Our post ${id}`,
    hashtags: [],
    likes,
    comments: 0,
    views: null,
    shares: null,
    counts_hidden: false,
    thumbnail_path: `client-1/pull-1/${id}.png`,
    duration_seconds: null,
  });
  await page.route("**/rest/v1/posts**", (r) =>
    r.fulfill(
      json(
        r.request().url().includes("pull_id=eq.pull-1")
          ? [
              own("o1", 40),
              own("o2", 1200),
              own("o3", 300),
              { ...own("h1", 9000), competitor_id: "c-hims" },
            ]
          : [],
      ),
    ),
  );
  await ready(page, "/brand");
  const posts = page
    .getByRole("link", { name: /^OBU Health on Instagram/ })
    .filter({ visible: true });
  // Best first; a competitor's post never shows here. 18i: one row (phones scroll it sideways).
  await expect(posts.first()).toHaveAccessibleName(
    "OBU Health on Instagram, 1.2K likes (opens the post)",
  );
  await expect(posts).toHaveCount(3);
  await expect(posts.first()).toHaveAttribute("href", "https://instagram.com/p/o2");
  await expect(page.getByText("No posts to show yet")).toHaveCount(0);
  await noSidewaysScroll(page);
});

test("18c Next to competitors: made once from the latest pull, with pillar stats", async ({
  page,
}, info) => {
  await setup(page, { brand: FULL, photos: 5 });
  const calls = await stubLooks(page);
  await ready(page, "/brand");
  // 18i: palette strips and one Blip line, at every size.
  await expect(
    page.getByText("Hims, WeightWatchers and LifeMD all look blue and white.", { exact: false }),
  ).toBeVisible();
  expect(calls).toHaveLength(1);
  const body = calls[0] as {
    pullId: string;
    sheet: string;
    rows: {
      key: string;
      colours: string;
      palette: string[];
      inSheet: boolean;
      postIds: string[];
    }[];
    captionPostIds: string[];
  };
  expect(body.pullId).toBe("pull-1");
  expect(body.sheet).toMatch(/^data:image\/jpeg;base64,/);
  expect(body.rows.map((r) => r.key)).toEqual(["client", "c-hims", "c-ww", "c-lifemd"]);
  // Colours read from the pictures in the browser.
  expect(body.rows.find((r) => r.key === "c-hims")).toMatchObject({
    colours: "navy",
    inSheet: true,
  });
  expect(body.rows.find((r) => r.key === "c-lifemd")?.colours).toBe("white");
  expect(body.rows[0]).toMatchObject({ key: "client", colours: "sage + coral", inSheet: true });
  expect(body.captionPostIds).toHaveLength(9);

  const card = page.getByRole("list", { name: "How each brand looks" });
  await expect(card.getByRole("listitem")).toHaveCount(7); // client + 3 + 3 without pictures
  // The style words stay as each row's tooltip (and for screen readers).
  await expect(card.getByRole("listitem").nth(1)).toHaveAttribute(
    "title",
    "navy + white · studio product shots",
  );
  await expect(card.getByRole("listitem").first()).toHaveAttribute(
    "title",
    "sage + coral · warm real photos · serif headlines",
  );
  await expect(card.getByText("No pictures", { exact: true })).toHaveCount(3);
  // Pillars: name, bar, %; what wins in each is the tooltip.
  const pillars = page.getByRole("region", { name: "Pillars" });
  await expect(pillars.getByText("34%")).toBeVisible();
  await expect(pillars.getByTitle("Carousels win · 2.1×")).toBeVisible();
  await expect(pillars.getByTitle("No clear winner")).toBeVisible();
  await noSidewaysScroll(page);
  if (isPhone(page)) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`brand-competitors-${info.project.name}.png`, {
    fullPage: true,
  });

  await expect(page.getByRole("link", { name: "See their posts" })).toHaveAttribute(
    "href",
    /\/instagram$/,
  );

  // Already made: opening the page again doesn't ask again.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Brand", level: 1 })).toBeVisible();
  await page.waitForTimeout(300);
  expect(calls).toHaveLength(1);
});

test("Next to competitors: a rate limit says so; Try again works", async ({ page }) => {
  await setup(page, { brand: FULL });
  const calls = await stubLooks(page, {
    replies: [{ status: 429, body: { error: "rate_limited", retryAfter: 30 } }],
  });
  await ready(page, "/brand");
  await expect(
    page.getByText("Groq asked Blip to slow down. Try again in a minute."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTitle("navy + white · studio product shots").first()).toBeVisible();
  expect(calls).toHaveLength(2);
});

test("pillar stats: pillars changed since → Update redoes only the pillars", async ({ page }) => {
  const renamed = {
    ...FULL,
    pillars: [...FULL.pillars.slice(0, 3), { id: "food", name: "Food first", description: "" }],
  };
  await setup(page, { brand: renamed });
  const calls = await stubLooks(page, { look: LOOK });
  await ready(page, "/brand");
  await expect(page.getByText("Pillars changed since the comparison.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Pillars" }).getByText("34%")).toBeHidden();
  await page.getByRole("button", { name: "Update" }).click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0]).toMatchObject({ only: ["pillars"] });
});

test("no pull yet: says when the comparison comes", async ({ page }) => {
  await setup(page, { brand: FULL });
  await ready(page, "/brand");
  const next = page.getByRole("region", { name: "Next to competitors" });
  await expect(next.getByText("Shows after the first Refresh")).toBeVisible();
  await expect(
    next.getByText("We compare colours and style from competitors’ top posts."),
  ).toBeVisible();
  // Refresh here opens the same pull dialog as the header.
  await next.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

// ───────────────────────────────────────────── B5: photos from the website, Instagram or both

test("Find the brand: website photos only skips Instagram (about 1 credit)", async ({ page }) => {
  const { setBrand } = await setup(page);
  const bodies: Record<string, unknown>[] = [];
  page.on("request", (req) => {
    if (
      req.url().includes("/functions/v1/scan-site") &&
      req.method() === "POST" &&
      (req.postDataJSON() as { mode?: string }).mode !== "dna"
    )
      bodies.push(req.postDataJSON() as Record<string, unknown>);
  });
  const scan = await stubScan(page, setBrand);
  await ready(page, "/brand");
  const choice = page.getByRole("group", { name: "Photos from" });
  await expect(choice.getByRole("checkbox", { name: /Their website/ })).toBeChecked();
  await expect(choice.getByRole("checkbox", { name: /Instagram \(@obuhealth\)/ })).toBeChecked();
  await expect(page.getByText("About 3 credits", { exact: true })).toBeVisible();
  await choice.getByRole("checkbox", { name: /Instagram/ }).click();
  await expect(page.getByText("About 1 credit", { exact: true })).toBeVisible();
  // The last box can't be unticked.
  await expect(choice.getByRole("checkbox", { name: /Their website/ })).toBeDisabled();
  await page.getByRole("button", { name: "Find the brand" }).click();
  await expect(page.getByText("Blip found OBU Health’s brand 🎉")).toBeVisible();
  expect(scan.calls).toEqual(["site", "voice", "finish"]);
  expect(bodies[0]).toMatchObject({ step: "site", photos: ["website"] });
});

test("Scan again: pick where photos come from", async ({ page }, info) => {
  const { setBrand } = await setup(page, { brand: READY });
  const bodies: Record<string, unknown>[] = [];
  page.on("request", (req) => {
    if (
      req.url().includes("/functions/v1/scan-site") &&
      req.method() === "POST" &&
      (req.postDataJSON() as { mode?: string }).mode !== "dna"
    )
      bodies.push(req.postDataJSON() as Record<string, unknown>);
  });
  const calls = await stubRescan(page, setBrand);
  await ready(page, "/brand");
  await page.getByRole("button", { name: "Scan again" }).click();
  const ask = page.getByRole("dialog", { name: "Scan obuhealth.com again?" });
  await ask.getByRole("checkbox", { name: /Instagram/ }).click();
  await expect(
    ask.getByText(
      "Blip reads the website again (about 1 credit). Nothing changes until you pick what to use.",
    ),
  ).toBeVisible();
  if (!isPhone(page))
    await expect(ask).toHaveScreenshot(`brand-scan-again-${info.project.name}.png`);
  await ask.getByRole("button", { name: "Scan again" }).click();
  await expect(
    page.getByRole("dialog", { name: "OBU Health’s brand changed a little" }),
  ).toBeVisible();
  expect(calls.map((c) => c.step)).toEqual(["site", "voice", "finish"]);
  expect(bodies[0]).toMatchObject({ step: "site", rescan: true, photos: ["website"] });
});

test("Their website: the homepage screenshot, in the Design DNA drawer (18i)", async ({
  page,
}, info) => {
  await setup(page, { brand: SCANNED, photos: 2 });
  await page.route("**/rest/v1/brand_assets**", (r) =>
    r.fulfill(
      json([
        {
          id: "s1",
          kind: "screenshot",
          source: "website",
          bucket: "brand-assets",
          path: "client-1/site-1.jpg",
          width: 1440,
          height: 900,
          alt: null,
          created_at: "2026-12-01T10:00:00Z",
        },
      ]),
    ),
  );
  await ready(page, "/brand");
  // The screenshot isn't a photo: the Photos tile leaves it out.
  await expect(page.getByRole("region", { name: "Photos & assets" })).toContainText(
    "No photos yet",
  );
  await page.getByRole("button", { name: "Open Design DNA" }).click();
  const drawer = page.getByRole("dialog", { name: "Design DNA" });
  await expect(drawer.getByRole("heading", { name: "Their website" })).toBeVisible();
  await expect(
    page.getByText(
      "Their homepage when Blip last looked, 1 Dec. Studio uses it as a style reference. Scroll to see the whole page.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "obuhealth.com homepage, as Blip saw it" }),
  ).toBeVisible();
  // Full page since the logo fix: it scrolls inside its frame (keyboard too).
  await expect(
    page.getByRole("region", { name: "obuhealth.com homepage (scrolls)" }),
  ).toHaveAttribute("tabindex", "0");
  const open = page.getByRole("link", { name: /Open obuhealth\.com/ });
  await expect(open).toHaveAttribute("href", "https://www.obuhealth.com");
  await expect(open).toHaveAttribute("target", "_blank");
  await noSidewaysScroll(page);
  if (isPhone(page)) await tapTargetsOk(page);
  if (!isPhone(page))
    await expect(
      drawer.getByRole("heading", { name: "Their website" }).locator("xpath=ancestor::section[1]"),
    ).toHaveScreenshot(`brand-their-website-${info.project.name}.png`);
});

// ───────────────────────────────────────────── Logo fix (2 Dec): Fetch logo again

test("Fetch logo again: reads the homepage for the logo, no rescan, no credits", async ({
  page,
}) => {
  await setup(page, { brand: FULL });
  const bodies: unknown[] = [];
  let answer: Record<string, unknown> = { status: "ok", mark: true, logos: 1, credits: 0 };
  await page.route("**/functions/v1/scan-site", (r) => {
    bodies.push(r.request().postDataJSON());
    return r.fulfill(json(answer));
  });
  await ready(page, "/brand");
  // 18i: in the Photos & assets drawer (the tile's pencil).
  await page.getByRole("button", { name: "Manage photos and logos" }).click();
  await page.getByRole("button", { name: "Fetch logo again" }).click();
  await expect(page.getByText("Found their logo")).toBeVisible();
  await expect(page.getByText("Mark updated · 1 logo added")).toBeVisible();
  expect(bodies).toEqual([{ mode: "logo", clientId: "client-1" }]);

  answer = { status: "not_found", mark: false, logos: 0, credits: 0 };
  await page.getByRole("button", { name: "Fetch logo again" }).click();
  await expect(page.getByText("Couldn’t find a logo on their website")).toBeVisible();
  await expect(page.getByText("Upload one instead.")).toBeVisible();

  // Logo fix 2: the free tiers found nothing → Firecrawl only on a press, with its cost on the button.
  answer = {
    status: "not_found",
    mark: false,
    logos: 0,
    credits: 0,
    canScrape: true,
    scrapeCredits: 1,
  };
  await page.getByRole("button", { name: "Fetch logo again" }).click();
  await expect(page.getByText("Couldn’t find a logo for free")).toBeVisible();
  expect(bodies).toHaveLength(3);
  answer = { status: "ok", mark: true, from: "firecrawl", logos: 0, credits: 1 };
  await page.getByRole("button", { name: "Try with Firecrawl · ~1 credit" }).click();
  await expect(page.getByText("Mark updated · 1 credit used")).toBeVisible();
  expect(bodies.at(-1)).toEqual({ mode: "logo", clientId: "client-1", firecrawl: true });
  if (isPhone(page)) await tapTargetsOk(page);
});

// ───────────────────────────────────────────── Design DNA (2 Dec, item 6)

const DNA = {
  summary: "Calm and clinical: lots of white, one teal accent, rounded cards.",
  type: {
    scale: [
      { role: "Display", size: 56, weight: 700, case: "sentence", tracking: "tight" },
      { role: "Heading", size: 28, weight: 600, case: "sentence", tracking: "normal" },
      { role: "Body", size: 16, weight: 400, case: "sentence", tracking: "normal" },
      { role: "Label", size: 12, weight: 600, case: "upper", tracking: "wide" },
    ],
    hierarchy: "Size does the work; weights stay between 400 and 700.",
  },
  spacing: { base: 8, rhythm: "Airy: wide margins and one idea per block." },
  radii: { small: 8, large: 9999, style: "pill buttons, soft cards" },
  composition: ["Headline left, photo right", "Cards in a row of three", "One button per block"],
  do: ["Lots of white space", "One teal accent per post", "Real people, natural light"],
  dont: ["No drop shadows", "No more than two typefaces", "No stock-photo smiles"],
  imageStyle: {
    recipe: "Natural-light photos of real people at home, soft and warm.",
    lighting: "soft daylight",
    subjects: "people at home",
    treatment: "light warm grade",
  },
  from: { screenshot: true, css: true },
  madeAt: "2026-12-02T10:00:00Z",
};

test("Design DNA: written free from the homepage, shown on the Brand page", async ({
  page,
}, info) => {
  await setup(page, { brand: FULL });
  const bodies: Record<string, unknown>[] = [];
  await page.route("**/functions/v1/scan-site", (r) => {
    bodies.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill(json({ status: "ok", dna: DNA }));
  });
  await ready(page, "/brand");
  // 18i: the tile shows specimens, corners, spacing and one style chip; the drawer has everything.
  const where = page.getByRole("region", { name: "Design DNA" });
  await expect(where.getByText("Not written yet")).toBeVisible();
  await expect(where.getByText("Blip reads their site and screenshot. Free.")).toBeVisible();
  await where.getByRole("button", { name: "Write Design DNA" }).click();
  await expect(where.getByRole("list", { name: "Type scale" })).toContainText("Display 56");
  // No screenshot stored in this setup: the server reads the page's CSS on its own.
  expect(bodies).toEqual([{ mode: "dna", clientId: "client-1" }]);
  await expect(where.getByText(DNA.summary)).toHaveCount(0);
  await noSidewaysScroll(page);
  if (isPhone(page)) await tapTargetsOk(page);
  await expect(where).toHaveScreenshot(`brand-design-dna-${info.project.name}.png`);

  await where.getByRole("button", { name: "Open Design DNA" }).click();
  const drawer = page.getByRole("dialog", { name: "Design DNA" });
  await expect(drawer.getByText(DNA.summary)).toBeVisible();
  await expect(drawer.getByRole("region", { name: "Type scale" })).toContainText("56 px / 700");
  await expect(drawer.getByText("8 px / pill · pill buttons, soft cards")).toBeVisible();
  await expect(drawer.getByText("No drop shadows")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Write again" })).toBeVisible();
  await drawer.getByRole("button", { name: "Close" }).first().click();
  await expect(drawer).toBeHidden();

  // 3 Dec: the Design DNA as Markdown, copied or saved as a .md file.
  const download = page.waitForEvent("download");
  await where.getByRole("button", { name: "Download .md" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("30reach-obu-health-design-dna.md");
  const md = readFileSync(await file.path(), "utf8");
  expect(md).toMatch(/^# OBU Health · Design DNA\n\n/);
  expect(md).toContain(DNA.summary);
  expect(md).toContain("- No drop shadows");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await where.getByRole("button", { name: "Copy as Markdown" }).click();
  await expect(page.getByRole("status").getByText("Design DNA copied as Markdown")).toBeVisible();
});
