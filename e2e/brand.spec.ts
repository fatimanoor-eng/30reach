import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { noSidewaysScroll, ready, signInAs, stubSupabase, tapTargetsOk } from "./helpers";

/*
 * Brand B1 (Figma 18a, 18c, 18e, 18f, M26). Every call is stubbed: brands (read), save_brand (RPC),
 * brand_assets, the brand-assets bucket, the clients row (rules). Google Fonts gets an empty stylesheet
 * (helpers), so previews use the fallback font.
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
  return { saves, clientPatches, assetInserts, uploads };
}

test("18a not set up: two ways in; the scan is coming, starter looks open", async ({
  page,
}, info) => {
  await setup(page);
  await ready(page, "/brand");
  await expect(page.getByRole("heading", { name: "Find OBU Health’s real brand" })).toBeVisible();
  await expect(
    page.getByText("Blip reads obuhealth.com and @obuhealth on Instagram"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Find the brand" })).toBeDisabled();
  await expect(page.getByText("Coming soon · About 3 credits")).toBeVisible();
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
  await expect(
    page.getByText("Starter look: Warm. Edit anything; Blip and Studio use it."),
  ).toBeVisible();
  // No voice yet: the page says Studio needs it.
  if (isPhone(page)) await page.getByRole("button", { name: /^Voice/ }).click();
  await expect(
    page.getByText("No voice yet. Studio needs it to write posts that sound like them."),
  ).toBeVisible();
});

test("18c brand page (M26 on phones): hero, pillars, voice, photos, rules, brand in action", async ({
  page,
}, info) => {
  await setup(page, { brand: FULL, photos: 5 });
  await ready(page, "/brand");
  await expect(page.getByRole("heading", { name: "OBU Health", level: 2 })).toBeVisible();
  await expect(page.getByRole("list", { name: "Colours" }).getByRole("listitem")).toHaveCount(5);
  await expect(
    page.getByText("Set up by the team. Edit anything; Blip and Studio use it."),
  ).toBeVisible();
  if (isPhone(page)) {
    await expect(
      page.getByRole("button", { name: /Content pillars 4 pillars · Myth-busting, Real stories…/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Voice Warm, straight-talking, medically careful/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Photos & assets 5 photos · 0 logos/ }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /Rules 2 rules/ })).toBeVisible();
  } else {
    await expect(page.getByText("Words we avoid")).toBeVisible();
    await expect(page.getByText("miracle, quick fix, guaranteed, cheat")).toBeVisible();
    await expect(
      page.getByText("No before / after photos or guaranteed weight loss"),
    ).toBeVisible();
    await expect(page.getByText("5 photos · 0 logos")).toBeVisible();
    await expect(
      page.getByRole("img", { name: /Sample post: You don’t need more willpower/ }),
    ).toBeVisible();
  }
  await noSidewaysScroll(page);
  if (isPhone(page)) await tapTargetsOk(page);
  await expect(page).toHaveScreenshot(`brand-page-${info.project.name}.png`, { fullPage: true });

  if (isPhone(page)) {
    await page.getByRole("button", { name: /^Voice/ }).click();
    const sectionPage = page.getByRole("dialog", { name: "Voice" });
    await expect(sectionPage.getByText("Words we use")).toBeVisible();
    await sectionPage.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByRole("dialog", { name: "Edit voice" })).toBeVisible();
  }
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
  if (isPhone(page)) {
    await page.getByRole("button", { name: /^Voice/ }).click();
    await page.getByRole("dialog", { name: "Voice" }).getByRole("button", { name: "Edit" }).click();
  } else {
    await page.getByRole("button", { name: "Add the voice" }).click();
  }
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
  if (isPhone(page)) {
    await page
      .getByRole("dialog", { name: "Voice" })
      .getByRole("button", { name: "Brand" })
      .click();
    await page.getByRole("button", { name: /^Content pillars/ }).click();
    await page
      .getByRole("dialog", { name: "Content pillars" })
      .getByRole("button", { name: "Edit" })
      .click();
  } else {
    await page.getByRole("button", { name: "Add pillars" }).click();
  }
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
  if (isPhone(page)) {
    await page.getByRole("button", { name: /^Rules/ }).click();
    await page
      .getByRole("dialog", { name: "Rules" })
      .getByRole("button", { name: "Add rule" })
      .click();
  } else {
    await page.getByRole("button", { name: "Add rule" }).click();
  }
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
  if (isPhone(page)) await page.getByRole("button", { name: /^Photos & assets/ }).click();
  const scope = isPhone(page) ? page.getByRole("dialog", { name: "Photos & assets" }) : page;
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
  if (isPhone(page)) await page.getByRole("button", { name: /^Photos & assets/ }).click();
  const scope = isPhone(page) ? page.getByRole("dialog", { name: "Photos & assets" }) : page;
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
