import { expect, test, type Page, type Route } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import {
  noSidewaysScroll,
  ready,
  savedFromRpc,
  signInAs,
  storedLink,
  storedPost,
  stubRounds,
  stubSupabase,
  tapTargetsOk,
} from "./helpers";

/*
 * Review, Part 1 (Figma 22d / 22e, 10 Dec 2026). Every call is stubbed: review_links, review_posts and the
 * review-media bucket (signed upload URL + PUT, signed URLs, list, remove). Images are tiny solid PNGs; the
 * "video" is a few bytes the browser can't decode, so its size is unknown (the app shows it as such).
 * Round 2 (11 Dec): formats per platform, per-platform captions, polls, threads, link cards (link-preview is
 * stubbed) and LinkedIn documents (a real 3-page PDF made with pdf-lib, drawn by pdf.js).
 * Round B1 (14 Dec): the editor's Versions list replaces the "Post on" chips (a row per platform, on or off; the
 * selected version's panel has its media, format and own caption); saves go through save_review_post().
 */
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});
const CLIENT = "client-1";

const WEEK_3 = {
  id: "link-3",
  client_id: CLIENT,
  name: "OBU · Week 3",
  created_at: "2026-12-09T10:00:00Z",
  share_token: "t".repeat(43),
  expires_at: "2027-12-24T04:59:00.000Z",
  revoked_at: null,
};
const savedPost = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  client_id: CLIENT,
  review_link_id: WEEK_3.id,
  caption: "Small steps count. #OurBestUs",
  platforms: ["instagram", "facebook"],
  media: [{ path: `${CLIENT}/${id}/1.jpg`, type: "image", width: 1080, height: 1350 }],
  goes_live_at: "2026-12-28T17:00:00.000Z",
  status: "in_review",
  formats: { instagram: "post", facebook: "photo" },
  captions: {},
  poll: null,
  thread: [],
  link: null,
  title: null,
  client_status: "waiting",
  decided_by_name: null,
  decided_at: null,
  changed_after_approval: false,
  created_at: "2026-12-09T12:00:00Z",
  updated_at: "2026-12-09T12:00:00Z",
  ...over,
});

type Stub = {
  uploads: string[];
  removed: string[][];
  inserts: Record<string, unknown>[];
  updates: Record<string, unknown>[];
  links: Record<string, unknown>[];
  deleted: string[];
  linkPreviews: string[];
};

async function setup(
  page: Page,
  opts: {
    posts?: ReturnType<typeof savedPost>[];
    links?: (typeof WEEK_3)[];
    failPosts?: boolean;
    /** link-preview's answer; "fail" = the function errors (the card then shows only the domain). */
    card?: { title: string | null; image: string | null } | "fail";
  } = {},
): Promise<Stub> {
  await stubSupabase(page);
  await signInAs(page);
  const stub: Stub = {
    uploads: [],
    removed: [],
    inserts: [],
    updates: [],
    links: [],
    deleted: [],
    linkPreviews: [],
  };
  const links = [...(opts.links ?? [WEEK_3])];
  const posts = [...(opts.posts ?? [])];

  await page.route("**/rest/v1/review_links**", (r) => {
    const req = r.request();
    if (req.method() === "POST") {
      const body = req.postDataJSON();
      stub.links.push(body);
      const row = { ...body, created_at: "2026-12-10T10:00:00Z", round: 1 };
      links.unshift(row);
      return r.fulfill(json(storedLink(row), 201));
    }
    return r.fulfill(json(links.map(storedLink)));
  });
  await stubRounds(page, () => links);
  // Round B1: a post and its versions are saved together by save_review_post(); the fixtures stay readable
  // (platforms, formats…) and are served as the database stores them (storedPost).
  await page.route("**/rest/v1/rpc/save_review_post", (r) => {
    const body = r.request().postDataJSON() as {
      p_post: Record<string, unknown>;
      p_versions: Record<string, unknown>[];
      p_is_new: boolean;
    };
    const now = new Date().toISOString();
    const saved = savedFromRpc(body);
    // Kept readable; the versions are made again from it when it's served.
    const row = { ...saved, versions: undefined };
    if (body.p_is_new) {
      stub.inserts.push(saved);
      posts.unshift({ ...row, created_at: now, updated_at: now } as unknown as ReturnType<
        typeof savedPost
      >);
    } else {
      stub.updates.push(saved);
      const i = posts.findIndex((p) => p.id === saved.id);
      posts[i] = { ...posts[i], ...row, updated_at: now };
    }
    return r.fulfill({ status: 204, body: "" });
  });
  await page.route("**/rest/v1/review_posts**", (r) => {
    const req = r.request();
    if (req.method() === "GET") {
      if (opts.failPosts) return r.fulfill(json({ message: "boom" }, 500));
      const id = new URL(req.url()).searchParams.get("id")?.replace("eq.", "");
      // .single() after a save: one row.
      if (id) return r.fulfill(json(storedPost(posts.find((p) => p.id === id)!)));
      return r.fulfill(json(posts.map(storedPost)));
    }
    if (req.method() === "DELETE") {
      const id = new URL(req.url()).searchParams.get("id")!.replace("eq.", "");
      stub.deleted.push(id);
      posts.splice(
        posts.findIndex((p) => p.id === id),
        1,
      );
      return r.fulfill({ status: 204, body: "" });
    }
    return r.fallback();
  });

  // Signed upload URL (POST), then the upload itself (PUT), at the same address.
  await page.route("**/storage/v1/object/upload/sign/review-media/**", (r: Route) => {
    const path = decodeURIComponent(
      new URL(r.request().url()).pathname.split("/object/upload/sign/review-media/")[1],
    );
    if (r.request().method() === "POST")
      return r.fulfill(json({ url: `/object/upload/sign/review-media/${path}?token=t` }));
    stub.uploads.push(path);
    return r.fulfill(json({ Key: `review-media/${path}` }));
  });
  // Signed URLs (batch, POST) and the files they point at (GET).
  await page.route("**/storage/v1/object/sign/review-media**", (r) => {
    const req = r.request();
    if (req.method() === "POST") {
      const { paths } = req.postDataJSON() as { paths: string[] };
      return r.fulfill(
        json(
          paths.map((p) => ({
            path: p,
            signedURL: `/object/sign/review-media/${p}?token=t`,
            error: null,
          })),
        ),
      );
    }
    if (new URL(req.url()).pathname.endsWith(".pdf"))
      return r.fulfill({ status: 200, contentType: "application/pdf", body: PDF_BYTES });
    return r.fulfill({
      status: 200,
      contentType: "image/png",
      body: solidPng([164, 120, 90], 40, 50),
    });
  });
  await page.route("**/functions/v1/link-preview", (r) => {
    stub.linkPreviews.push((r.request().postDataJSON() as { url: string }).url);
    if (opts.card === "fail") return r.fulfill(json({ error: "boom" }, 500));
    return r.fulfill(
      json(opts.card ?? { title: "Hunger was never the problem", image: CARD_IMAGE }),
    );
  });
  await page.route(CARD_IMAGE, (r) =>
    r.fulfill({ status: 200, contentType: "image/png", body: solidPng([30, 90, 160], 191, 100) }),
  );
  // Part 2: no client comments yet; my "seen" marks are accepted.
  await page.route("**/rest/v1/review_comments**", (r) => r.fulfill(json([])));
  await page.route("**/rest/v1/review_reads**", (r) =>
    r.request().method() === "GET" ? r.fulfill(json([])) : r.fulfill({ status: 201, body: "" }),
  );
  await page.route("**/storage/v1/object/list/review-media", (r) =>
    r.fulfill(json([{ name: "1.jpg" }])),
  );
  await page.route("**/storage/v1/object/review-media", (r) => {
    if (r.request().method() === "DELETE") stub.removed.push(r.request().postDataJSON().prefixes);
    return r.fulfill(json([]));
  });
  return stub;
}

const png = (name: string, rgb: [number, number, number]) => ({
  name,
  mimeType: "image/png",
  buffer: solidPng(rgb, 80, 100),
});
const IMAGES = [
  png("red.png", [220, 60, 60]),
  png("green.png", [60, 160, 90]),
  png("blue.png", [60, 90, 200]),
];
const VIDEO = {
  name: "clip.mp4",
  mimeType: "video/mp4",
  buffer: Buffer.from("not really a video"),
};

const CARD_IMAGE = "https://cdn.example.test/card.png";
/** A real 3-page A4-ish PDF (pdf.js draws it in the LinkedIn document view). */
let PDF_BYTES: Buffer;
test.beforeAll(async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 3; i++)
    doc.addPage([600, 750]).drawText(`Page ${i + 1}`, { x: 50, y: 680, size: 40 });
  PDF_BYTES = Buffer.from(await doc.save());
});
const pdfFile = () => ({ name: "deck.pdf", mimeType: "application/pdf", buffer: PDF_BYTES });

const fileInput = (page: Page) => page.getByTestId("review-file-input");
const thumbs = (page: Page) => page.getByTestId("review-thumb");
const phone = (page: Page) => page.locator("figure[aria-label]");
const uploadsDone = (page: Page) => expect(page.getByRole("progressbar")).toHaveCount(0);
/** Round B1: the editor's Versions list. */
const versionsList = (page: Page) => page.getByRole("list", { name: "Versions" });
const turnOn = (page: Page, name: string) =>
  versionsList(page)
    .getByRole("button", { name: `Turn on ${name}`, exact: true })
    .click();
const versionRow = (page: Page, name: string) =>
  versionsList(page).getByRole("button", { name: new RegExp(`^${name}, `) });
const pick = (page: Page, name: string) => versionRow(page, name).click();
const mainCaption = (page: Page) => page.getByLabel("Main caption");

test.describe("Review", () => {
  test("empty composer and preview", async ({ page }) => {
    await setup(page);
    await ready(page, "/review/drafts/new");
    await expect(page.getByRole("heading", { name: "New post" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Not saved yet" })).toBeVisible();
    // Polish round: a new post starts with no platform ticked; the main media can still come first, and the save
    // says to pick a platform.
    await expect(phone(page)).toHaveCount(0);
    await expect(
      versionsList(page).getByRole("button", { name: "Turn on Instagram" }),
    ).toBeVisible();
    await expect(page.getByRole("region", { name: "Main media" })).toBeVisible();
    await expect(page.getByTestId("review-file-input")).toBeAttached();
    await expect(page.getByTestId("save-reason")).toContainText("Pick at least one platform");
    await expect(versionsList(page).getByRole("button", { name: "Turn on TikTok" })).toContainText(
      "Off · needs a video or photos",
    );
    await expect(
      versionsList(page).getByRole("button", { name: "Turn on Facebook" }),
    ).toContainText(/Off$/);
    await expect(page.getByRole("button", { name: "Add to review link" })).toBeDisabled();
    await noSidewaysScroll(page);
    if (isPhone(page)) await tapTargetsOk(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page).toHaveScreenshot("review-empty.png", { fullPage: true });
  });

  test("a disabled save says why: the first reason, +N more, and the full list", async ({
    page,
  }) => {
    await setup(page);
    await ready(page, "/review/drafts/new");
    const add = page.getByRole("button", { name: "Add to review link" });
    const draft = page.getByRole("button", { name: "Save draft" });
    const reason = page.getByTestId("save-reason");

    // Polish round: nothing ticked yet, so that's the first reason; then Instagram, as before.
    await expect(add).toBeDisabled();
    await expect(draft).toBeDisabled();
    await expect(reason).toContainText("Pick at least one platform");
    await expect(add).toHaveAccessibleDescription(/^Pick at least one platform/);
    await turnOn(page, "Instagram");
    await expect(versionRow(page, "Instagram")).toHaveAttribute("aria-current", "true");

    // Empty: both buttons are off; the line names the first reason, and the buttons point to it.
    await expect(reason).toContainText("Add media or write a caption");
    await expect(add).toHaveAccessibleDescription(/^Add media or write a caption/);

    // A text post on X that's too long, with no review link picked: two reasons, the first shown.
    await turnOn(page, "X");
    await mainCaption(page).fill("a".repeat(300));
    await page.getByLabel("Review link", { exact: true }).selectOption("");
    await expect(draft).toBeEnabled();
    await expect(add).toBeDisabled();
    await expect(reason).toContainText("Caption is over X’s 280 limit");
    const more = reason.getByRole("button", { name: "+1 more" });
    await expect(more).toBeVisible();
    await expect(add).toHaveAccessibleDescription(
      "Caption is over X’s 280 limit. Also: Pick a review link.",
    );

    // The full list: tap / click "+1 more" (works on touch; scrolling closes it, so get there first) …
    await more.scrollIntoViewIfNeeded();
    await more.click();
    const tip = page.getByRole("tooltip").filter({ visible: true });
    await expect(tip).toHaveCount(1);
    await expect(tip.getByTestId("save-reasons")).toHaveText(
      "· Caption is over X’s 280 limit· Pick a review link",
    );
    await page.keyboard.press("Escape");
    await expect(page.getByRole("tooltip").filter({ visible: true })).toHaveCount(0);
    // … or hover the buttons (pointer devices).
    if (!isPhone(page)) {
      await add.hover({ force: true });
      await expect(page.getByRole("tooltip").filter({ visible: true })).toContainText(
        "Pick a review link",
      );
      await page.mouse.move(0, 0);
    }
    if (isPhone(page)) await tapTargetsOk(page);

    // One left: no "+N more". None left: the line goes and the button is on.
    await mainCaption(page).fill("Short enough");
    await expect(reason).toHaveText("Pick a review link");
    await expect(reason.getByRole("button")).toHaveCount(0);
    await page.getByLabel("Review link", { exact: true }).selectOption(WEEK_3.id);
    await expect(reason).toHaveCount(0);
    await expect(add).toBeEnabled();
  });

  test("upload images, reorder, platforms, views, save to a new link", async ({ page }) => {
    const stub = await setup(page);
    await ready(page, "/review/drafts/new");
    // Polish round: nothing is ticked on a new post; these start with Instagram on, as before.
    await turnOn(page, "Instagram");

    // Upload: three images make a carousel; each goes to {client}/{post}/{n}.jpg.
    await fileInput(page).setInputFiles(IMAGES);
    await expect(thumbs(page)).toHaveCount(3);
    await uploadsDone(page);
    await expect(page.getByText("3 images · carousel")).toBeVisible();
    expect(stub.uploads).toHaveLength(3);
    expect(stub.uploads.map((p) => p.split("/").pop()).sort()).toEqual(["1.jpg", "2.jpg", "3.jpg"]);
    const order = () =>
      thumbs(page).evaluateAll((els) =>
        els.map((e) => e.getAttribute("data-path")!.split("/").pop()),
      );
    expect(await order()).toEqual(["1.jpg", "2.jpg", "3.jpg"]);
    await expect(page.getByText("1/3")).toBeVisible();

    // Reorder: drag the third onto the first; it becomes the cover.
    if (!isPhone(page)) {
      // The media sit in the version's panel, below the caption and the Versions list.
      await thumbs(page).nth(2).scrollIntoViewIfNeeded();
      const from = (await thumbs(page).nth(2).boundingBox())!;
      const to = (await thumbs(page).nth(0).boundingBox())!;
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + from.width / 2 - 20, from.y + from.height / 2, { steps: 4 });
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
      await page.mouse.up();
    } else {
      // Phones: the keyboard sensor does the same (space, arrow, space).
      await thumbs(page).nth(2).locator("[aria-roledescription=sortable]").focus();
      await page.keyboard.press("Space");
      // dnd-kit listens for the arrows only once the drag has started.
      await expect(thumbs(page).nth(2).locator("[aria-roledescription=sortable]")).toHaveClass(
        /cursor-grabbing/,
      );
      for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowLeft");
      // Drop once the first slot shows it's the target (a person can't press faster than that).
      await expect(thumbs(page).nth(0)).toHaveClass(/ring-2/);
      await page.keyboard.press("Space");
    }
    await expect.poll(order).toEqual(["3.jpg", "1.jpg", "2.jpg"]);
    await expect(thumbs(page).first().getByText("Cover")).toBeVisible();

    // Versions: X turns on (and is the one edited); the main caption is counted against X; over 280 is named
    // and blocks "Add to review link".
    await turnOn(page, "X");
    await expect(versionRow(page, "X")).toHaveAttribute("aria-current", "true");
    await expect(versionRow(page, "X")).toContainText("Images · main media");
    const caption = mainCaption(page);
    await caption.fill(`${"Hunger was never the problem. ".repeat(10)}#GLP1`);
    await expect(page.getByText("Too long for X by 25.")).toBeVisible();
    await expect(page.getByRole("list", { name: "Checks" })).toContainText(
      "Caption too long for X",
    );
    await caption.fill(
      "What if hunger was never really the problem? Swipe to see what’s really happening.\n\n#GLP1 #OurBestUs",
    );
    await expect(page.getByText("Counted against X, the shortest limit you picked.")).toBeVisible();
    await expect(page.getByRole("list", { name: "Checks" })).toContainText("Caption fits on both");
    // The preview follows the version edited (X): its checks.
    await expect(page.getByRole("list", { name: "Checks" })).toContainText("3 of 4 images");
    // The formats follow the media: images on X, a carousel on Instagram (each in its version's panel).
    await expect(page.getByLabel("X format")).toHaveValue("images");
    await pick(page, "Instagram");
    await expect(page.getByLabel("Instagram format")).toHaveValue("carousel");
    await expect(page.getByRole("list", { name: "Checks" })).toContainText("3 of 20 slides");
    await expect(versionRow(page, "Instagram")).toContainText("Carousel · main media");

    // The three views (Instagram), then X: its profile too (Round D: every platform has one).
    const platformTabs = page.getByRole("radiogroup", { name: "Platform" });
    const views = page.getByRole("radiogroup", { name: "View" });
    await views.getByRole("radio", { name: "Profile" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "Instagram profile");
    await views.getByRole("radio", { name: "Opened" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "Instagram post, opened");
    await expect(phone(page).getByText("#OurBestUs")).toHaveClass(/text-blue/);
    await views.getByRole("radio", { name: "Feed" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "Instagram feed");
    // "… more" opens the whole caption in place (bug 1, round 2).
    await expect(phone(page).getByText("#OurBestUs")).toHaveCount(0);
    await phone(page).getByRole("button", { name: "… more" }).click();
    await expect(phone(page).getByText("#OurBestUs")).toBeVisible();
    await expect(phone(page).getByRole("button", { name: "… more" })).toHaveCount(0);
    await platformTabs.getByRole("radio", { name: "X" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "X feed");
    await views.getByRole("radio", { name: "Profile" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "X profile");
    await expect(phone(page).getByText("Pinned")).toBeVisible();
    await expect(phone(page).getByTestId("this-post")).toHaveCount(1);
    await views.getByRole("radio", { name: "Feed" }).click();
    await platformTabs.getByRole("radio", { name: "Instagram" }).click();

    // Goes live (ET) and a new review link.
    await page.getByLabel("Goes live").fill("2026-12-28T12:00");
    await page.getByLabel("Review link", { exact: true }).selectOption({ label: "New link…" });
    const dialog = page.getByRole("dialog", { name: "New review link" });
    await dialog.getByLabel("Name").fill("OBU · Week 4");
    await dialog.getByRole("button", { name: "Make link" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByLabel("Review link", { exact: true })).toHaveValue(
      String(stub.links[0].id),
    );

    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page).toHaveScreenshot("review-filled.png", { fullPage: true });

    // Save: inserted with the order, platforms and time; the URL remembers the post.
    await page.getByRole("button", { name: "Add to review link" }).click();
    await expect(page.getByText("Added to OBU · Week 4")).toBeVisible();
    expect(stub.inserts).toHaveLength(1);
    const row = stub.inserts[0] as { media: { path: string }[] } & Record<string, unknown>;
    expect(row.status).toBe("in_review");
    expect(row.platforms).toEqual(["instagram", "x"]);
    expect(row.goes_live_at).toBe("2026-12-28T17:00:00.000Z");
    expect(row.review_link_id).toBe(stub.links[0].id);
    expect(row.media.map((m) => m.path.split("/").pop())).toEqual(["3.jpg", "1.jpg", "2.jpg"]);
    expect(row.formats).toEqual({ instagram: "carousel", x: "images" });
    expect(row.captions).toEqual({});
    expect(row.poll).toBeNull();
    expect(row.thread).toEqual([]);
    expect(row.link).toBeNull();
    await expect(page).toHaveURL(new RegExp(`/review/${stub.links[0].id}/${row.id}$`));
    await expect(
      page.getByRole("status").filter({ hasText: "In review · saved just now" }),
    ).toBeVisible();

    // Removing an image and saving again updates the post and removes that file.
    await page.getByRole("button", { name: "Remove Image 3" }).click();
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    expect(stub.updates).toHaveLength(1);
    expect(stub.updates[0].status).toBe("draft");
    expect(stub.removed.flat().map((p) => p.split("/").pop())).toEqual(["2.jpg"]);
  });

  test("one video: TikTok turns on; images can't be mixed in", async ({ page }) => {
    await setup(page);
    await ready(page, "/review/drafts/new");
    // Polish round: nothing is ticked on a new post; these start with Instagram on, as before.
    await turnOn(page, "Instagram");
    await fileInput(page).setInputFiles([VIDEO]);
    await expect(thumbs(page)).toHaveCount(1);
    await uploadsDone(page);
    await expect(page.getByText("1 video", { exact: true }).first()).toBeVisible();
    await expect(versionsList(page).getByRole("button", { name: "Turn on TikTok" })).toContainText(
      /Off$/,
    );
    await expect(page.getByLabel("Instagram format")).toHaveValue("reel");

    // Turning TikTok on makes it the version edited, and the preview's tab.
    await turnOn(page, "TikTok");
    const platformTabs = page.getByRole("radiogroup", { name: "Platform" });
    await expect(platformTabs.getByRole("radio", { name: "TikTok" })).toBeChecked();
    await expect(phone(page)).toHaveAttribute("aria-label", "TikTok For You");
    // TikTok: For You and Profile only.
    await expect(views(page).getByRole("radio")).toHaveText(["For You", "Profile"]);
    await expect(phone(page).locator("video")).toHaveAttribute("autoplay", "");
    expect(
      await phone(page)
        .locator("video")
        .evaluate((v: HTMLVideoElement) => v.muted && v.loop),
    ).toBe(true);
    await expect(page.getByRole("list", { name: "Checks" })).toContainText("Video size unknown");
    await page
      .getByRole("radiogroup", { name: "View" })
      .getByRole("radio", { name: "Profile" })
      .click();
    await expect(phone(page)).toHaveAttribute("aria-label", "TikTok profile");

    // Mixing: refused with a clear message.
    await fileInput(page).setInputFiles([IMAGES[0]]);
    await expect(
      page.getByText(/images \(a carousel\), one video or one PDF, not a mix/),
    ).toBeVisible();
    await expect(thumbs(page)).toHaveCount(1);

    // Removing the video: TikTok (and Instagram) say what they need, and leave the preview.
    await page.getByRole("button", { name: "Remove Video" }).click();
    await expect(versionRow(page, "TikTok")).toContainText("Needs a video or photos");
    await expect(versionRow(page, "Instagram")).toContainText("Needs a photo or a video");
    await expect(platformTabs.getByRole("radio", { name: "TikTok" })).toHaveCount(0);
  });

  test("a video over 50 MB is refused with the reason", async ({ page }, testInfo) => {
    await setup(page);
    await ready(page, "/review/drafts/new");
    // Polish round: nothing is ticked on a new post; these start with Instagram on, as before.
    await turnOn(page, "Instagram");
    // Playwright can't pass a buffer over 50 MB: write a 51 MB file and pass its path.
    const big = testInfo.outputPath("long.mov");
    writeFileSync(big, Buffer.alloc(51 * 1024 * 1024));
    await fileInput(page).setInputFiles(big);
    await expect(page.getByText(/long\.mov is 51 MB\. Videos can be up to 50 MB/)).toBeVisible();
    await expect(thumbs(page)).toHaveCount(0);
  });

  test("All posts: open one, delete one", async ({ page }) => {
    const stub = await setup(page, {
      posts: [
        savedPost("p-1"),
        savedPost("p-2", { caption: "Second post", status: "draft", review_link_id: null }),
      ],
    });
    await ready(page, "/review/drafts/new");
    await page.getByRole("button", { name: /All posts/ }).click();
    const drawer = page.getByRole("dialog", { name: "All posts" });
    await expect(drawer.getByRole("listitem")).toHaveCount(2);
    await expect(drawer.getByRole("listitem").first()).toContainText(
      "Small steps count. #OurBestUs",
    );
    await expect(drawer.getByRole("listitem").first()).toContainText("28 Dec, 12 pm ET");
    await expect(drawer.getByRole("listitem").first()).toContainText("OBU · Week 3");
    await expect(drawer.getByRole("listitem").first()).toContainText("To review");
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page).toHaveScreenshot("review-all-posts.png");

    await drawer.getByRole("button", { name: /^Small steps count/ }).click();
    await expect(drawer).toBeHidden();
    await expect(page.getByRole("heading", { name: "Edit post" })).toBeVisible();
    await expect(mainCaption(page)).toHaveValue("Small steps count. #OurBestUs");
    await expect(page.getByLabel("Review link", { exact: true })).toHaveValue("link-3");
    await expect(page).toHaveURL(/\/review\/link-3\/p-1$/);

    await page.getByRole("button", { name: /All posts/ }).click();
    await drawer.getByRole("button", { name: "Delete “Second post”" }).click();
    const confirm = page.getByRole("dialog", { name: "Delete this post?" });
    await confirm.getByRole("button", { name: "Delete post" }).click();
    await expect(page.getByText("Post deleted")).toBeVisible();
    expect(stub.deleted).toEqual(["p-2"]);
    expect(stub.removed.flat()).toEqual([`${CLIENT}/p-2/1.jpg`]);
  });

  test("load error", async ({ page }) => {
    await setup(page, { failPosts: true });
    await ready(page, "/review/drafts/new");
    await expect(page.getByText("Couldn’t load Review")).toBeVisible();
  });

  test("Review is in the nav", async ({ page }) => {
    await setup(page);
    if (isPhone(page)) {
      await ready(page, "/more");
      await page.getByRole("link", { name: /Review/ }).click();
    } else {
      await ready(page, "/overview");
      await page.getByRole("link", { name: "Review", exact: true }).click();
    }
    await expect(page).toHaveURL(/\/c\/obu-health\/review$/);
    // 11 Dec: at 1440 × 900 every group fits above Ask Blip, without scrolling the nav.
    if ((page.viewportSize()?.width ?? 0) >= 1200) {
      const sidebar = page.getByRole("complementary", { name: "Sidebar" });
      const nav = sidebar.getByRole("navigation", { name: "Main" });
      const fits = await nav.evaluate((el) => el.scrollHeight <= el.clientHeight);
      expect(fits, "the sidebar nav scrolls at 900 px").toBe(true);
      const community = (await sidebar.getByRole("link", { name: "Community" }).boundingBox())!;
      const askBlip = (await sidebar.getByRole("button", { name: /Ask Blip/ }).boundingBox())!;
      expect(community.y + community.height).toBeLessThanOrEqual(askBlip.y);
    }
    await expect(page.getByRole("heading", { level: 1, name: "Review" })).toBeVisible();
  });
});

/** A real paste event with one image, sent to what has focus (like ⌘V). */
async function pasteImage(page: Page) {
  const bytes = [...solidPng([40, 160, 90], 80, 100)];
  await page.evaluate((data) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(data)], "image.png", { type: "image/png" }));
    (document.activeElement ?? document.body).dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }),
    );
  }, bytes);
}

test.describe("Review versions (round B1)", () => {
  const approvedPost = () =>
    savedPost("p-1", {
      platforms: ["instagram", "facebook", "x"],
      formats: { instagram: "post", facebook: "photo", x: "images" },
      captions: { facebook: "Facebook’s own" },
      client_status: "approved",
      decided_by_name: "Doug",
      decided_at: "2026-12-14T10:00:00Z",
    });

  test("X gets its own media; saving sends only X back to Doug, after asking", async ({ page }) => {
    const stub = await setup(page, {
      posts: [approvedPost()],
      links: [{ ...WEEK_3, reviewer_name: "Doug" } as typeof WEEK_3],
    });
    await ready(page, "/review/link-3/p-1");

    // Every version shows the client's decision: a dot on its row, and on its preview tab (in its name too).
    await expect(versionsList(page).getByTestId("version-status")).toHaveCount(3);
    await expect(versionRow(page, "Instagram")).toHaveAccessibleName(
      "Instagram, Post · main media, approved",
    );
    await expect(tabs(page).getByRole("radio", { name: "Facebook, approved" })).toBeVisible();
    await expect(page.getByTestId("reset-note")).toHaveCount(0);

    // X: "Its own media" starts empty (Polish round), with "Copy main media"; a pasted image goes to it, not to
    // the others.
    await pick(page, "X");
    await expect(tabs(page).getByRole("radio", { name: "X, approved" })).toBeChecked();
    await page
      .getByRole("radiogroup", { name: "X uses" })
      .getByRole("radio", { name: "Its own media" })
      .click();
    await expect(page.getByText("X’s own media", { exact: true })).toBeVisible();
    await expect(thumbs(page)).toHaveCount(0);
    await expect(page.getByText(/^Empty: add X’s own photos or video/)).toBeVisible();
    await expect(page.getByTestId("save-reason")).toContainText(
      "Add X’s own media, or switch it to Main media",
    );
    await page.getByRole("button", { name: "Copy main media" }).click();
    await expect(thumbs(page)).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Copy main media" })).toHaveCount(0);
    await page.getByRole("heading", { name: "Edit post" }).click();
    await pasteImage(page);
    await expect(thumbs(page)).toHaveCount(2);
    await uploadsDone(page);
    await expect(versionRow(page, "X")).toContainText("Images · own media");
    await expect(phone(page)).toHaveAttribute("aria-label", "X feed");
    await expect(checks(page)).toContainText("2 of 4 images");
    await pick(page, "Instagram");
    await expect(thumbs(page)).toHaveCount(1);
    await expect(page.getByTestId("reset-note")).toHaveText(
      "Saving sends X back to Doug as “To review”. Other versions stay as they are.",
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page).toHaveScreenshot("review-versions.png", { fullPage: true });

    // X was approved: they're asked first. Keep editing changes nothing.
    await page.getByRole("button", { name: "Add to review link" }).click();
    const confirm = page.getByRole("dialog", { name: "Send X back to Doug?" });
    await expect(confirm).toContainText("Doug approved it.");
    await confirm.getByRole("button", { name: "Keep editing" }).click();
    expect(stub.updates).toHaveLength(0);
    await page.getByRole("button", { name: "Add to review link" }).click();
    await confirm.getByRole("button", { name: "Save and send back" }).click();
    await expect(page.getByText("Added to OBU · Week 3")).toBeVisible();
    const saved = stub.updates[0] as { versions: { platform: string; media: unknown[] | null }[] };
    expect(saved.versions.map((v) => [v.platform, v.media?.length ?? null])).toEqual([
      ["instagram", null],
      ["facebook", null],
      ["x", 2],
    ]);
  });

  test("a main caption edit sends back the versions using it; turning one off", async ({
    page,
  }) => {
    const stub = await setup(page, { posts: [approvedPost()] });
    await ready(page, "/review/link-3/p-1");
    await mainCaption(page).fill("Small steps, every day.");
    // Facebook has its own caption: it stays. No reviewer on the link: "the client".
    await expect(page.getByTestId("reset-note")).toHaveText(
      "Saving sends Instagram and X back to the client as “To review”. Other versions stay as they are.",
    );
    // Turning X off: it leaves the list of versions to save (and the note).
    await pick(page, "X");
    await page.getByRole("button", { name: "Turn off X" }).click();
    await expect(versionsList(page).getByRole("button", { name: "Turn on X" })).toBeVisible();
    await expect(page.getByTestId("reset-note")).toHaveText(
      "Saving sends Instagram back to the client as “To review”. Other versions stay as they are.",
    );
    await page.getByRole("button", { name: "Add to review link" }).click();
    await page
      .getByRole("dialog", { name: "Send Instagram back to the client?" })
      .getByRole("button", { name: "Save and send back" })
      .click();
    await expect(page.getByText("Added to OBU · Week 3")).toBeVisible();
    expect(stub.updates[0].platforms).toEqual(["instagram", "facebook"]);
    expect(stub.updates[0].captions).toEqual({ facebook: "Facebook’s own" });
  });
});

const preview = (page: Page) => page.getByRole("region", { name: "Preview" });
const checks = (page: Page) => page.getByRole("list", { name: "Checks" });
const views = (page: Page) => page.getByRole("radiogroup", { name: "View" });
const tabs = (page: Page) => page.getByRole("radiogroup", { name: "Platform" });
const shot = async (page: Page, name: string) => {
  await preview(page).scrollIntoViewIfNeeded();
  // The phone's sticky app bar, tab bar and Blip button would sit over a tall element: hide them for the shot.
  const hide = await page.addStyleTag({
    content: ".sticky, .fixed { visibility: hidden !important; }",
  });
  await expect(preview(page)).toHaveScreenshot(name);
  await hide.evaluate((el) => (el as HTMLElement).remove());
};

test.describe("Review formats (round 2)", () => {
  test("a saved post has the same views as a new one, Profile included", async ({ page }) => {
    await setup(page, {
      posts: [
        savedPost("p-1"),
        savedPost("p-2", { caption: "Second post", platforms: ["x", "instagram"] }),
      ],
    });
    // Opened straight from its address (/review/{link}/{post}).
    await ready(page, "/review/link-3/p-1");
    await expect(mainCaption(page)).toHaveValue("Small steps count. #OurBestUs");
    await expect(phone(page)).toHaveAttribute("aria-label", "Instagram feed");
    await views(page).getByRole("radio", { name: "Profile" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "Instagram profile");
    await expect(phone(page).getByTestId("this-post")).toHaveCount(1);
    await expect(phone(page).getByText("This post", { exact: true })).toBeVisible();
    await views(page).getByRole("radio", { name: "Opened" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "Instagram post, opened");

    // Leaving the preview on Facebook, then opening another saved post: it starts like a new one.
    await tabs(page).getByRole("radio", { name: "Facebook" }).click();
    await page.getByRole("button", { name: /All posts/ }).click();
    await page
      .getByRole("dialog", { name: "All posts" })
      .getByRole("button", { name: /^Second post/ })
      .click();
    await expect(mainCaption(page)).toHaveValue("Second post");
    await expect(phone(page)).toHaveAttribute("aria-label", "Instagram feed");
    await expect(views(page).getByRole("radio", { name: "Profile" })).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await views(page).getByRole("radio", { name: "Profile" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "Instagram profile");
  });

  test("Instagram Reel and Story: Feed / Full screen", async ({ page }) => {
    await setup(page);
    await ready(page, "/review/drafts/new");
    // Polish round: nothing is ticked on a new post; these start with Instagram on, as before.
    await turnOn(page, "Instagram");
    await fileInput(page).setInputFiles(IMAGES);
    await uploadsDone(page);
    await page.getByLabel("Instagram format").selectOption("story");
    // A Story has no grid and no caption.
    await expect(views(page).getByRole("radio")).toHaveText(["Feed", "Full screen"]);
    await expect(phone(page)).toHaveAttribute("aria-label", "Instagram stories tray");
    await expect(page.getByRole("button", { name: "Edit for this platform" })).toHaveCount(0);
    await expect(checks(page)).toContainText("Stories have no caption");
    await expect(checks(page)).toContainText("Story is 4:5, 9:16 fills the screen");
    await expect(checks(page)).toContainText("3 story frames");
    await views(page).getByRole("radio", { name: "Full screen" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "Instagram story, full screen");
    await expect(phone(page).getByText("Send message")).toBeVisible();
    await phone(page).getByRole("button", { name: "Next frame" }).click();
    await expect(phone(page).getByRole("button", { name: "Previous frame" })).toBeEnabled();
    await shot(page, "review-ig-story.png");

    // A Reel needs a video: listed, but not pickable with photos.
    await expect(page.getByLabel("Instagram format").locator("option[value=reel]")).toBeDisabled();
    for (const name of ["Remove Image 1, cover", "Remove Image 1, cover", "Remove Image 1, cover"])
      await page.getByRole("button", { name }).click();
    await fileInput(page).setInputFiles([VIDEO]);
    await uploadsDone(page);
    await page.getByLabel("Instagram format").selectOption("reel");
    await expect(views(page).getByRole("radio")).toHaveText(["Feed", "Profile", "Full screen"]);
    await expect(phone(page)).toHaveAttribute("aria-label", "Instagram reel, full screen");
    await expect(phone(page).getByText("Original audio")).toBeVisible();
    await expect(checks(page)).toContainText("Reel size unknown");
    await views(page).getByRole("radio", { name: "Feed" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "Instagram reel in the feed");
    await expect(phone(page).getByRole("img", { name: "Instagram" })).toBeVisible();
  });

  test("Facebook photos, Story and Reel", async ({ page }) => {
    await setup(page);
    await ready(page, "/review/drafts/new");
    // Polish round: nothing is ticked on a new post; these start with Instagram on, as before.
    await turnOn(page, "Instagram");
    await fileInput(page).setInputFiles([...IMAGES, ...IMAGES]);
    await uploadsDone(page);
    await turnOn(page, "Facebook");
    await expect(page.getByLabel("Facebook format")).toHaveValue("photos");
    await tabs(page).getByRole("radio", { name: "Facebook" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "Facebook feed");
    // Six photos (kit 8012:210): one over two, "+3" on the last.
    await expect(phone(page).getByTestId("fb-collage")).toBeVisible();
    await expect(phone(page).getByText("+3", { exact: true })).toBeVisible();
    // Opened: every photo, one under the other, and "Write a comment…".
    await views(page).getByRole("radio", { name: "Opened" }).click();
    await expect(phone(page).locator('img[alt=""]')).toHaveCount(6);
    await expect(phone(page).getByText("Write a comment…")).toBeVisible();
    // The page, with this post outlined.
    await views(page).getByRole("radio", { name: "Profile" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "Facebook page");
    await expect(phone(page).getByTestId("this-post")).toHaveCount(1);
    await views(page).getByRole("radio", { name: "Feed" }).click();
    await page.getByLabel("Facebook format").selectOption("story");
    await expect(phone(page)).toHaveAttribute("aria-label", "Facebook stories row");
    await views(page).getByRole("radio", { name: "Full screen" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "Facebook story, full screen");
    await expect(page.getByLabel("Facebook format").locator("option[value=reel]")).toBeDisabled();
    await expect(page.getByLabel("Facebook format").locator("option[value=text]")).toBeDisabled();
  });

  test("text and link posts, each platform's own caption", async ({ page }) => {
    const stub = await setup(page);
    await ready(page, "/review/drafts/new");
    // Polish round: nothing is ticked on a new post; these start with Instagram on, as before.
    await turnOn(page, "Instagram");
    await turnOn(page, "Facebook");
    await turnOn(page, "LinkedIn");
    const long = `${"Hunger was never the problem, and the science says why. ".repeat(4)}#GLP1`;
    await mainCaption(page).fill(long);
    await expect(page.getByLabel("LinkedIn format")).toHaveValue("text");
    await pick(page, "Facebook");
    await expect(page.getByLabel("Facebook format")).toHaveValue("text");
    await expect(checks(page)).toContainText("Text post");

    // "… See more" opens the rest in place.
    await expect(phone(page)).toHaveAttribute("aria-label", "Facebook feed");
    await phone(page).getByRole("button", { name: "… See more" }).click();
    await expect(phone(page).getByText("#GLP1")).toBeVisible();

    // Link posts: the card comes from link-preview (one link for the versions that are link posts).
    await page.getByLabel("Facebook format").selectOption("link");
    await pick(page, "LinkedIn");
    await page.getByLabel("LinkedIn format").selectOption("link");
    await expect(page.getByRole("button", { name: "Add to review link" })).toBeDisabled();
    await expect(page.getByTestId("save-reason")).toContainText("Add the link");
    await page.getByLabel("Link for Facebook and LinkedIn").fill("obuhealth.com/glp1");
    await page.getByLabel("Link for Facebook and LinkedIn").press("Enter");
    await expect(
      page.getByRole("status").filter({ hasText: "Hunger was never the problem" }),
    ).toBeVisible();
    expect(stub.linkPreviews).toEqual(["https://obuhealth.com/glp1"]);
    const card = phone(page).getByTestId("link-card");
    await expect(card).toContainText("obuhealth.com");
    await expect(card).toContainText("Hunger was never the problem");
    await expect(card.locator("img")).toBeVisible();
    await expect(checks(page)).toContainText("Link card: obuhealth.com");
    await pick(page, "Facebook");
    await expect(phone(page)).toHaveAttribute("aria-label", "Facebook feed");
    await shot(page, "review-fb-link.png");

    // LinkedIn gets its own caption: "Edited", counted against 3,000, "Use main caption" puts it back.
    await tabs(page).getByRole("radio", { name: "LinkedIn" }).click();
    await page.getByRole("button", { name: "Edit for this platform" }).click();
    await expect(page.getByText("Edited", { exact: true })).toBeVisible();
    await page.getByLabel("LinkedIn caption").fill("A shorter one for LinkedIn.");
    await expect(phone(page).getByText("A shorter one for LinkedIn.")).toBeVisible();
    await expect(page.getByText(/LinkedIn has its own caption/)).toBeVisible();
    await tabs(page).getByRole("radio", { name: "Facebook" }).click();
    await expect(phone(page).getByText("A shorter one for LinkedIn.")).toHaveCount(0);
    if (isPhone(page)) await tapTargetsOk(page);
    await noSidewaysScroll(page);

    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    const row = stub.inserts[0] as Record<string, unknown>;
    expect(row.formats).toEqual({ facebook: "link", linkedin: "link" });
    expect(row.captions).toEqual({ linkedin: "A shorter one for LinkedIn." });
    expect(row.link).toEqual({
      url: "https://obuhealth.com/glp1",
      domain: "obuhealth.com",
      title: "Hunger was never the problem",
      image: CARD_IMAGE,
    });
    expect(row.media).toEqual([]);

    await tabs(page).getByRole("radio", { name: "LinkedIn" }).click();
    await page.getByRole("button", { name: "Use main caption" }).click();
    await expect(page.getByLabel("LinkedIn caption")).toHaveCount(0);
    await phone(page).getByRole("button", { name: "…more" }).click();
    await expect(phone(page).getByText("#GLP1")).toBeVisible();
  });

  test("a link whose page can't be read shows a plain card with the domain", async ({ page }) => {
    await setup(page, { card: "fail" });
    await ready(page, "/review/drafts/new");
    // Polish round: nothing is ticked on a new post; these start with Instagram on, as before.
    await turnOn(page, "Instagram");
    await turnOn(page, "X");
    await mainCaption(page).fill("Read this.");
    await page.getByLabel("X format").selectOption("link");
    await page.getByLabel("Link for X").fill("https://www.obuhealth.com/");
    await page.getByLabel("Link for X").blur();
    await expect(
      page.getByText("Couldn’t read the page, so the card shows obuhealth.com."),
    ).toBeVisible();
    await expect(phone(page).getByTestId("link-card")).toHaveText("obuhealth.com");
    await expect(checks(page)).toContainText("No preview for obuhealth.com, shows the domain");
  });

  test("polls on X and LinkedIn", async ({ page }) => {
    const stub = await setup(page);
    await ready(page, "/review/drafts/new");
    // Polish round: nothing is ticked on a new post; these start with Instagram on, as before.
    await turnOn(page, "Instagram");
    await turnOn(page, "X");
    await turnOn(page, "LinkedIn");
    await mainCaption(page).fill("What keeps you moving?");
    await page.getByLabel("LinkedIn format").selectOption("poll");
    await pick(page, "X");
    await page.getByLabel("X format").selectOption("poll");
    await expect(page.getByText("Poll on X and LinkedIn")).toBeVisible();
    await expect(checks(page)).toContainText("Poll needs 2–4 options (has 0)");
    await page.getByLabel("Option 1", { exact: true }).fill("Walks");
    await page.getByLabel("Option 2", { exact: true }).fill("Weights");
    await page.getByRole("button", { name: "Add option" }).click();
    await page.getByLabel("Option 3", { exact: true }).fill("Something a lot longer than X");
    await expect(checks(page)).toContainText("Option 3 is over X’s 25");
    await expect(page.getByTestId("save-reason")).toContainText("Option 3 is over X’s 25");
    await page.getByLabel("Option 3", { exact: true }).fill("Dance class");
    await expect(checks(page)).toContainText("Poll has 3 options");
    await page.getByLabel("Length on X").selectOption("3");
    await expect(phone(page)).toHaveAttribute("aria-label", "X feed");
    await expect(phone(page).getByTestId("poll")).toContainText("0 votes · 3 days left");
    await expect(
      phone(page).getByRole("list", { name: "Poll options" }).getByRole("listitem"),
    ).toHaveText(["Walks", "Weights", "Dance class"]);
    await shot(page, "review-x-poll.png");
    await tabs(page).getByRole("radio", { name: "LinkedIn" }).click();
    await expect(phone(page).getByTestId("poll")).toContainText("The author can see how you vote.");
    await expect(phone(page).getByTestId("poll")).toContainText("0 votes • 1w left");

    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    expect(stub.inserts[0].poll).toEqual({
      options: ["Walks", "Weights", "Dance class"],
      x_days: 3,
      linkedin: "1w",
    });

    // A poll can't have media: adding a photo (to the main media) switches X back to Images.
    await fileInput(page).setInputFiles([IMAGES[0]]);
    await uploadsDone(page);
    await pick(page, "X");
    await expect(page.getByLabel("X format")).toHaveValue("images");
    await expect(page.getByLabel("X format").locator("option[value=poll]")).toBeDisabled();
  });

  test("an X thread with its own media per part", async ({ page }) => {
    const stub = await setup(page);
    await ready(page, "/review/drafts/new");
    // Polish round: nothing is ticked on a new post; these start with Instagram on, as before.
    await turnOn(page, "Instagram");
    await fileInput(page).setInputFiles([...IMAGES, ...IMAGES]);
    await uploadsDone(page);
    await turnOn(page, "X");
    await mainCaption(page).fill("1/ Why hunger isn’t the problem 🧵");
    await tabs(page).getByRole("radio", { name: "X" }).click();
    await expect(checks(page)).toContainText("X shows 4 of 6 images, use a Thread");
    await page.getByLabel("X format").selectOption("thread");
    await expect(checks(page)).toContainText("Thread part 2 is empty");
    await page.getByLabel("Part 2", { exact: true }).fill("2/ It’s the signals.");
    await page.getByTestId("part-2-file-input").setInputFiles([IMAGES[1]]);
    await expect(page.getByTestId("part-thumb")).toHaveCount(1);
    await uploadsDone(page);
    await page.getByRole("button", { name: "Add part" }).click();
    await page.getByLabel("Part 3", { exact: true }).fill("3/ More at obuhealth.com");
    await expect(checks(page)).toContainText("Thread: 3 parts");
    // The timeline shows the first post and "Show this thread"; opened, the next parts under it ("2/3", "3/3"),
    // joined by the line (kit 8013:220).
    await expect(phone(page)).toHaveAttribute("aria-label", "X thread");
    await expect(phone(page).getByText("Show this thread")).toBeVisible();
    await views(page).getByRole("radio", { name: "Opened" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "X thread, opened");
    await expect(
      phone(page).getByRole("list", { name: "Thread" }).getByRole("listitem"),
    ).toHaveCount(2);
    await expect(phone(page).getByText("2/3")).toBeVisible();
    await expect(phone(page).getByText("3/3")).toBeVisible();
    await expect(phone(page).getByTestId("thread-line")).toHaveCount(1);
    await shot(page, "review-x-thread.png");

    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    const row = stub.inserts[0] as { thread: { text: string; media: { path: string }[] }[] };
    expect(row.thread.map((p) => p.text)).toEqual([
      "2/ It’s the signals.",
      "3/ More at obuhealth.com",
    ]);
    expect(row.thread[0].media).toHaveLength(1);
    expect(row.thread[0].media[0].path).toMatch(/\/7\.jpg$/);
    expect(stub.uploads).toHaveLength(7);
  });

  test("a LinkedIn document from a PDF", async ({ page }) => {
    const stub = await setup(page);
    await ready(page, "/review/drafts/new");
    // Polish round: nothing is ticked on a new post; these start with Instagram on, as before.
    await turnOn(page, "Instagram");
    await fileInput(page).setInputFiles([pdfFile()]);
    await uploadsDone(page);
    await expect(page.getByText("PDF · 3 pages")).toBeVisible();
    expect(stub.uploads[0]).toMatch(/\/1\.pdf$/);
    // Overnight 1.3: no ticked platform could take it, so LinkedIn is on (it was Instagram, which can't).
    await expect(
      versionsList(page).getByRole("button", { name: /^LinkedIn, Document/ }),
    ).toBeVisible();
    for (const name of ["Instagram", "Facebook", "X", "TikTok"])
      await expect(
        versionsList(page).getByRole("button", { name: `Turn on ${name}` }),
      ).toContainText("Off · a PDF posts to LinkedIn only (as a document)");
    await mainCaption(page).fill("Our GLP-1 guide, in 3 pages.");
    await expect(page.getByLabel("LinkedIn format")).toHaveValue("document");
    const doc = phone(page).getByTestId("document");
    await expect(doc).toContainText("1 / 3");
    await expect(doc.locator("canvas")).toBeVisible();
    await expect(checks(page)).toContainText("Document: 3 pages");
    // The long "A PDF posts to LinkedIn only" rows once made the page 404 px wide on a 390 px phone, and the
    // zoomed-out page put "Next page" under the canvas.
    await noSidewaysScroll(page);
    await doc.getByRole("button", { name: "Next page" }).click();
    await expect(doc).toContainText("2 / 3");
    await expect(doc.locator('canvas[data-drawn="2"]')).toBeVisible();
    await shot(page, "review-li-document.png");
  });

  test("TikTok photo carousel", async ({ page }) => {
    await setup(page);
    await ready(page, "/review/drafts/new");
    // Polish round: nothing is ticked on a new post; these start with Instagram on, as before.
    await turnOn(page, "Instagram");
    await fileInput(page).setInputFiles(IMAGES);
    await uploadsDone(page);
    await turnOn(page, "TikTok");
    await expect(page.getByLabel("TikTok format")).toHaveValue("photo");
    await tabs(page).getByRole("radio", { name: "TikTok" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "TikTok photo carousel");
    await phone(page).getByRole("button", { name: "Next slide" }).click();
    await expect(checks(page)).toContainText("3 of 35 photos");
    await expect(page.getByLabel("TikTok format").locator("option[value=video]")).toBeDisabled();
  });
});

/** A solid-colour PNG. */
function solidPng(rgb: [number, number, number], width: number, height: number): Buffer {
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
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(width).fill(rgb).flat())]);
  const raw = Buffer.concat(Array(height).fill(row));
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

test.describe("Polish round (editor)", () => {
  test("TikTok's sound line, and videos start muted with a sound button", async ({ page }) => {
    const stub = await setup(page);
    await ready(page, "/review/drafts/new");
    await turnOn(page, "TikTok");
    await fileInput(page).setInputFiles([VIDEO]);
    await uploadsDone(page);
    await expect(phone(page)).toHaveAttribute("aria-label", "TikTok For You");
    // Empty: "original sound · {name}", as TikTok shows it.
    await expect(phone(page).getByTestId("tiktok-sound")).toHaveText(/^original sound · /);
    const sound = page.getByLabel("Sound (optional)");
    await sound.fill("Song title · Artist name");
    await expect(phone(page).getByTestId("tiktok-sound")).toHaveText("Song title · Artist name");
    // Only TikTok has it.
    await turnOn(page, "Instagram");
    await expect(page.getByLabel("Sound (optional)")).toHaveCount(0);
    await pick(page, "TikTok");

    // The video starts muted; the button turns the sound on and off (and doesn't leave a pin).
    const video = phone(page).locator("video");
    expect(await video.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
    const toggle = phone(page).getByTestId("sound-toggle");
    await expect(toggle).toHaveAccessibleName("Turn sound on");
    await toggle.click();
    expect(await video.evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);
    await expect(toggle).toHaveAccessibleName("Turn sound off");
    await toggle.click();
    expect(await video.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
    if (isPhone(page)) await tapTargetsOk(page);

    await mainCaption(page).fill("30 seconds on why we start slow.");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect.poll(() => stub.inserts.length).toBe(1);
    const versions = (stub.inserts[0] as { versions: { platform: string; sound: unknown }[] })
      .versions;
    expect(versions.find((v) => v.platform === "tiktok")?.sound).toBe("Song title · Artist name");
    expect(versions.find((v) => v.platform === "instagram")?.sound).toBeNull();
  });

  test("Facebook's own media starts empty, with Copy main media", async ({ page }) => {
    await setup(page);
    await ready(page, "/review/drafts/new");
    await turnOn(page, "Instagram");
    await fileInput(page).setInputFiles(IMAGES.slice(0, 2));
    await expect(thumbs(page)).toHaveCount(2);
    await uploadsDone(page);
    await turnOn(page, "Facebook");
    await page
      .getByRole("radiogroup", { name: "Facebook uses" })
      .getByRole("radio", { name: "Its own media" })
      .click();
    // Empty: none of Instagram's images.
    await expect(thumbs(page)).toHaveCount(0);
    await expect(page.getByText(/^Empty: add Facebook’s own photos or video/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Add to review link" })).toBeDisabled();
    await page.getByRole("button", { name: "Copy main media" }).click();
    await expect(thumbs(page)).toHaveCount(2);
    // Instagram still has its two, as main media.
    await pick(page, "Instagram");
    await expect(thumbs(page)).toHaveCount(2);
  });

  test("every select has its chevron, clear of the right edge", async ({ page }) => {
    await setup(page);
    const check = async () => {
      const selects = page.locator("select:visible");
      await expect(selects.first()).toBeVisible();
      const n = await selects.count();
      expect(n).toBeGreaterThan(0);
      for (let i = 0; i < n; i++) {
        const gap = await selects.nth(i).evaluate((el) => {
          const wrap = el.parentElement!;
          const icon = wrap.querySelector('[data-testid="select-chevron"]');
          if (!icon || getComputedStyle(el).appearance !== "none") return -1;
          // The bordered box: the select itself, or the field around it.
          let box: Element = el;
          for (let p: Element | null = el; p; p = p.parentElement)
            if (parseFloat(getComputedStyle(p).borderRightWidth) > 0) {
              box = p;
              break;
            }
          return box.getBoundingClientRect().right - icon.getBoundingClientRect().right;
        });
        expect(gap, `select ${i}: chevron ${gap} px from the right edge`).toBeGreaterThanOrEqual(8);
        expect(gap).toBeLessThanOrEqual(16);
      }
    };
    await ready(page, "/review/drafts/new");
    await turnOn(page, "Instagram");
    await check();
    await ready(page, "/review/drafts/new?kind=profile");
    await check();
  });

  test("the preview is bigger and stays in view while the page scrolls", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop-1440", "side by side on computers only");
    await setup(page);
    await ready(page, "/review/drafts/new");
    await turnOn(page, "Instagram");
    await fileInput(page).setInputFiles(IMAGES.slice(0, 2));
    await uploadsDone(page);
    const column = page.getByTestId("preview-column");
    const width = await phone(page).evaluate((f) => f.getBoundingClientRect().width);
    // Bigger than before (300 px).
    expect(width).toBeGreaterThan(310);
    await page.mouse.wheel(0, 900);
    await expect
      .poll(() => column.evaluate((c) => Math.round(c.getBoundingClientRect().top)))
      .toBe(24);
    const box = await column.evaluate((c) => c.getBoundingClientRect().bottom);
    expect(box).toBeLessThanOrEqual(page.viewportSize()!.height);
  });
});
