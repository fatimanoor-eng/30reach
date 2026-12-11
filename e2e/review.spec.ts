import { expect, test, type Page, type Route } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { noSidewaysScroll, ready, signInAs, stubSupabase, tapTargetsOk } from "./helpers";

/*
 * Review, Part 1 (Figma 22d / 22e, 10 Dec 2026). Every call is stubbed: review_links, review_posts and the
 * review-media bucket (signed upload URL + PUT, signed URLs, list, remove). Images are tiny solid PNGs; the
 * "video" is a few bytes the browser can't decode, so its size is unknown (the app shows it as such).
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
};

async function setup(
  page: Page,
  opts: {
    posts?: ReturnType<typeof savedPost>[];
    links?: (typeof WEEK_3)[];
    failPosts?: boolean;
  } = {},
): Promise<Stub> {
  await stubSupabase(page);
  await signInAs(page);
  const stub: Stub = { uploads: [], removed: [], inserts: [], updates: [], links: [], deleted: [] };
  const links = [...(opts.links ?? [WEEK_3])];
  const posts = [...(opts.posts ?? [])];

  await page.route("**/rest/v1/review_links**", (r) => {
    const req = r.request();
    if (req.method() === "POST") {
      const body = req.postDataJSON();
      stub.links.push(body);
      const row = { ...body, created_at: "2026-12-10T10:00:00Z" };
      links.unshift(row);
      return r.fulfill(json(row, 201));
    }
    return r.fulfill(json(links));
  });
  await page.route("**/rest/v1/review_posts**", (r) => {
    const req = r.request();
    const now = new Date().toISOString();
    if (req.method() === "GET")
      return opts.failPosts ? r.fulfill(json({ message: "boom" }, 500)) : r.fulfill(json(posts));
    if (req.method() === "POST") {
      const body = req.postDataJSON();
      stub.inserts.push(body);
      const row = { ...body, created_at: now, updated_at: now };
      posts.unshift(row);
      return r.fulfill(json(row, 201));
    }
    if (req.method() === "PATCH") {
      const body = req.postDataJSON();
      stub.updates.push(body);
      const id = new URL(req.url()).searchParams.get("id")!.replace("eq.", "");
      const i = posts.findIndex((p) => p.id === id);
      posts[i] = { ...posts[i], ...body, updated_at: now };
      return r.fulfill(json(posts[i]));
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
    return r.fulfill({
      status: 200,
      contentType: "image/png",
      body: solidPng([164, 120, 90], 40, 50),
    });
  });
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

const fileInput = (page: Page) => page.getByTestId("review-file-input");
const thumbs = (page: Page) => page.getByTestId("review-thumb");
const phone = (page: Page) => page.locator("figure[aria-label]");
const uploadsDone = (page: Page) => expect(page.getByRole("progressbar")).toHaveCount(0);

test.describe("Review", () => {
  test("empty composer and preview", async ({ page }) => {
    await setup(page);
    await ready(page, "/review");
    await expect(page.getByRole("heading", { name: "New post" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Not saved yet" })).toBeVisible();
    await expect(phone(page)).toHaveAttribute("aria-label", "Instagram feed");
    await expect(page.getByRole("button", { name: "TikTok" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(page.getByText("TikTok turns on when you add a video.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add to review link" })).toBeDisabled();
    await noSidewaysScroll(page);
    if (isPhone(page)) await tapTargetsOk(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page).toHaveScreenshot("review-empty.png", { fullPage: true });
  });

  test("upload images, reorder, platforms, views, save to a new link", async ({ page }) => {
    const stub = await setup(page);
    await ready(page, "/review");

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
      for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("Space");
    }
    await expect.poll(order).toEqual(["3.jpg", "1.jpg", "2.jpg"]);
    await expect(thumbs(page).first().getByText("Cover")).toBeVisible();

    // Platforms: X joins; the caption is counted against X; over 280 is named and blocks "Add to review link".
    await page.getByRole("button", { name: "X", exact: true }).click();
    await expect(page.getByRole("button", { name: "X", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const caption = page.getByLabel("Caption");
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
    await expect(page.getByRole("list", { name: "Checks" })).toContainText("3 of 10 slides");

    // The three views (Instagram), then X: no profile grid there.
    const platformTabs = page.getByRole("radiogroup", { name: "Platform" });
    const views = page.getByRole("radiogroup", { name: "View" });
    await views.getByRole("radio", { name: "Profile grid" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "Instagram profile grid");
    await views.getByRole("radio", { name: "Opened" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "Instagram post, opened");
    await expect(phone(page).getByText("#OurBestUs")).toHaveClass(/text-blue/);
    await views.getByRole("radio", { name: "Feed" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "Instagram feed");
    await expect(phone(page).getByText("… more")).toBeVisible();
    await platformTabs.getByRole("radio", { name: "X" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "X feed");
    await expect(views.getByRole("radio", { name: "Profile grid" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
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
    await expect(page).toHaveURL(new RegExp(`post=${row.id}`));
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
    await ready(page, "/review");
    await fileInput(page).setInputFiles([VIDEO]);
    await expect(thumbs(page)).toHaveCount(1);
    await uploadsDone(page);
    await expect(page.getByText("1 video", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("TikTok turns on when you add a video.")).toBeHidden();

    await page.getByRole("button", { name: "TikTok" }).click();
    const platformTabs = page.getByRole("radiogroup", { name: "Platform" });
    await platformTabs.getByRole("radio", { name: "TikTok" }).click();
    await expect(phone(page)).toHaveAttribute("aria-label", "TikTok feed");
    await expect(phone(page).locator("video")).toHaveAttribute("autoplay", "");
    expect(
      await phone(page)
        .locator("video")
        .evaluate((v: HTMLVideoElement) => v.muted && v.loop),
    ).toBe(true);
    await expect(page.getByRole("list", { name: "Checks" })).toContainText("Cover size unknown");
    await page
      .getByRole("radiogroup", { name: "View" })
      .getByRole("radio", { name: "Profile grid" })
      .click();
    await expect(phone(page)).toHaveAttribute("aria-label", "TikTok profile grid");

    // Mixing: refused with a clear message.
    await fileInput(page).setInputFiles([IMAGES[0]]);
    await expect(page.getByText(/either images \(a carousel\) or one video/)).toBeVisible();
    await expect(thumbs(page)).toHaveCount(1);

    // Removing the video turns TikTok off again.
    await page.getByRole("button", { name: "Remove Video" }).click();
    await expect(page.getByRole("button", { name: "TikTok" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(platformTabs.getByRole("radio", { name: "TikTok" })).toHaveCount(0);
  });

  test("a video over 50 MB is refused with the reason", async ({ page }, testInfo) => {
    await setup(page);
    await ready(page, "/review");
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
    await ready(page, "/review");
    await page.getByRole("button", { name: /All posts/ }).click();
    const drawer = page.getByRole("dialog", { name: "All posts" });
    await expect(drawer.getByRole("listitem")).toHaveCount(2);
    await expect(drawer.getByRole("listitem").first()).toContainText(
      "Small steps count. #OurBestUs",
    );
    await expect(drawer.getByRole("listitem").first()).toContainText("28 Dec, 12 pm ET");
    await expect(drawer.getByRole("listitem").first()).toContainText("OBU · Week 3");
    await expect(drawer.getByRole("listitem").first()).toContainText("In review");
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page).toHaveScreenshot("review-all-posts.png");

    await drawer.getByRole("button", { name: /^Small steps count/ }).click();
    await expect(drawer).toBeHidden();
    await expect(page.getByRole("heading", { name: "Edit post" })).toBeVisible();
    await expect(page.getByLabel("Caption")).toHaveValue("Small steps count. #OurBestUs");
    await expect(page.getByLabel("Review link", { exact: true })).toHaveValue("link-3");
    await expect(page).toHaveURL(/post=p-1/);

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
    await ready(page, "/review");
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
