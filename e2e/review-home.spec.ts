import { expect, test, type Page, type Route } from "@playwright/test";
import { solidPng } from "./overview-fixtures";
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
 * Review v2, Round A (Figma 24a / 24b, 14 Dec 2026): Review opens on the links. The links list (needs-you banner,
 * tabs, search, rows with Copy link, the drafts row), a link's page (summary, post cards, settings, Add post) and
 * ⌘V paste (on the link's page: a new post with the image; in the editor: added to the media).
 * Every call is stubbed. Times are relative to now, so "2 h ago" stays true.
 */
const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});
const CLIENT = "client-1";
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
type Row = Record<string, unknown>;

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

const link = (id: string, name: string, over: Row = {}): Row => ({
  id,
  client_id: CLIENT,
  name,
  created_at: "2026-12-01T10:00:00Z",
  share_token: `${id.replace(/[^a-z0-9]/g, "")}${"t".repeat(43)}`.slice(0, 43),
  expires_at: "2030-01-10T04:59:00.000Z",
  revoked_at: null,
  reviewer_name: "Doug",
  client_opened_at: null,
  client_opened_name: null,
  ...over,
});
const post = (id: string, linkId: string | null, title: string, over: Row = {}): Row => ({
  id,
  client_id: CLIENT,
  review_link_id: linkId,
  caption: `${title}. Small steps count.`,
  platforms: ["instagram", "facebook"],
  media: [{ path: `${CLIENT}/${id}/1.jpg`, type: "image", width: 1080, height: 1350 }],
  goes_live_at: null,
  status: linkId ? "in_review" : "draft",
  formats: { instagram: "post", facebook: "photo" },
  captions: {},
  poll: null,
  thread: [],
  link: null,
  title,
  client_status: "waiting",
  decided_by_name: null,
  decided_at: null,
  changed_after_approval: false,
  created_at: "2026-12-02T12:00:00Z",
  updated_at: "2026-12-02T12:00:00Z",
  ...over,
});
const note = (id: string, postId: string, body: string, hours: number): Row => ({
  id,
  post_id: postId,
  author_name: "Doug",
  author_kind: "client",
  body,
  slide: 0,
  pin_x: null,
  pin_y: null,
  resolved_at: null,
  created_at: ago(hours),
});

function world() {
  const day = (d: number) => `2026-12-${String(d).padStart(2, "0")}T17:00:00.000Z`;
  return {
    links: [
      link("week-4", "Week 4", {
        created_at: "2026-12-10T10:00:00Z",
        client_opened_at: ago(2),
        client_opened_name: "Doug",
      }),
      link("week-3", "Week 3", { created_at: "2026-12-05T10:00:00Z", client_opened_at: ago(30) }),
      link("holiday", "Holiday Stories", { created_at: "2026-12-08T10:00:00Z" }),
      link("week-1", "Week 1", { expires_at: "2026-12-01T04:59:00.000Z" }),
    ],
    posts: [
      post("p-1", "week-4", "What if hunger was never really the problem?", {
        goes_live_at: day(28),
        client_status: "approved",
        decided_by_name: "Doug",
        decided_at: ago(5),
      }),
      post("p-2", "week-4", "Skip the resolution. Make a plan.", {
        goes_live_at: day(30),
        client_status: "approved",
        decided_by_name: "Doug",
        decided_at: ago(5),
      }),
      post("p-3", "week-4", "Our Best Us, not a new us", {
        goes_live_at: "2027-01-01T17:00:00.000Z",
        client_status: "changes",
        decided_by_name: "Doug",
        decided_at: ago(2),
      }),
      post("p-4", "week-4", "Your first weeks, explained", {
        goes_live_at: "2027-01-03T17:00:00.000Z",
        platforms: ["instagram", "x", "linkedin"],
      }),
      post("p-5", "week-3", "Walk it off", {
        goes_live_at: day(21),
        client_status: "approved",
        decided_by_name: "Doug",
        decided_at: ago(30),
      }),
      post("p-6", "holiday", "Happy holidays", { goes_live_at: day(24) }),
      post("p-7", "holiday", "New year, same you", { goes_live_at: day(26) }),
      post("d-1", null, "A draft idea"),
      post("d-2", null, "Another draft"),
    ],
    comments: [
      note("c-1", "p-3", "Could the gold word say appetite instead of hunger?", 2),
      note("c-2", "p-4", "Love this one.", 2.5),
    ],
    reads: [] as Row[],
    inserts: [] as Row[],
    linkInserts: [] as Row[],
    uploads: [] as string[],
    /** Overnight 1.2: deleted post ids, and the files removed from storage. */
    deleted: [] as string[],
    removed: [] as string[],
    /** Polish round: links deleted with delete_review_link(). */
    linkDeletes: [] as string[],
  };
}
type World = ReturnType<typeof world>;

async function setup(page: Page, w: World = world()) {
  await stubSupabase(page);
  await signInAs(page);
  const idOf = (url: string) => new URL(url).searchParams.get("id")?.replace("eq.", "");
  await page.route("**/rest/v1/review_links**", (r) => {
    const req = r.request();
    if (req.method() === "POST") {
      const body = req.postDataJSON() as Row;
      w.linkInserts.push(body);
      const row = link(String(body.id), String(body.name), {
        reviewer_name: body.reviewer_name ?? null,
        created_at: new Date().toISOString(),
      });
      // A new link starts in Round 1 (the database's trigger).
      w.links.unshift({ ...row, round: 1 });
      return r.fulfill(json(storedLink({ ...row, round: 1 }), 201));
    }
    if (req.method() === "PATCH") {
      const l = w.links.find((x) => x.id === idOf(req.url()))!;
      Object.assign(l, req.postDataJSON());
      return r.fulfill(json(storedLink(l)));
    }
    return r.fulfill(json(w.links.map(storedLink)));
  });
  await stubRounds(page, () => w.links);
  // Polish round: a link goes with its posts, in one call (the files are removed first, by the page).
  await page.route("**/rest/v1/rpc/delete_review_link", (r) => {
    const { p_link } = r.request().postDataJSON() as { p_link: string };
    const gone = w.posts.filter((p) => p.review_link_id === p_link);
    w.linkDeletes.push(p_link);
    w.posts = w.posts.filter((p) => p.review_link_id !== p_link);
    w.links = w.links.filter((l) => l.id !== p_link);
    return r.fulfill(json(gone.length));
  });
  // Round B1: saved through save_review_post(); fixtures stay readable and are served as stored (storedPost).
  await page.route("**/rest/v1/rpc/save_review_post", (r) => {
    const body = r.request().postDataJSON() as { p_post: Row; p_versions: Row[] };
    // Kept readable (no versions): they're made again from it when it's served.
    const row = { ...savedFromRpc(body), versions: undefined };
    w.inserts.push(row);
    const now = new Date().toISOString();
    w.posts.unshift({ ...row, created_at: now, updated_at: now });
    return r.fulfill({ status: 204, body: "" });
  });
  await page.route("**/rest/v1/review_posts**", (r) => {
    const req = r.request();
    if (req.method() === "DELETE") {
      const id = idOf(req.url())!;
      w.deleted.push(id);
      w.posts = w.posts.filter((p) => p.id !== id);
      return r.fulfill({ status: 204, body: "" });
    }
    if (req.method() !== "GET") return r.fallback();
    const id = new URL(req.url()).searchParams.get("id")?.replace("eq.", "");
    if (id) return r.fulfill(json(storedPost(w.posts.find((p) => p.id === id)!)));
    return r.fulfill(json(w.posts.map(storedPost)));
  });
  await page.route("**/rest/v1/review_comments**", (r) => r.fulfill(json(w.comments)));
  await page.route("**/rest/v1/review_reads**", (r) => {
    const req = r.request();
    if (req.method() === "GET") return r.fulfill(json(w.reads));
    const body = req.postDataJSON() as Row;
    w.reads = w.reads.filter((x) => x.post_id !== body.post_id).concat(body);
    return r.fulfill({ status: 201, body: "" });
  });
  await page.route("**/storage/v1/object/upload/sign/review-media/**", (r) => {
    const path = decodeURIComponent(
      new URL(r.request().url()).pathname.split("/object/upload/sign/review-media/")[1],
    );
    if (r.request().method() === "POST")
      return r.fulfill(json({ url: `/object/upload/sign/review-media/${path}?token=t` }));
    w.uploads.push(path);
    return r.fulfill(json({ Key: `review-media/${path}` }));
  });
  // A post's folder lists one file; deleting it removes that file.
  await page.route("**/storage/v1/object/list/review-media", (r) =>
    r.fulfill(json([{ name: "1.jpg" }])),
  );
  await page.route("**/storage/v1/object/review-media", (r) => {
    if (r.request().method() === "DELETE")
      w.removed.push(...(r.request().postDataJSON().prefixes as string[]));
    return r.fulfill(json([]));
  });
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
    const id = new URL(req.url()).pathname.split("/").at(-2) ?? "";
    const shade = (id.charCodeAt(id.length - 1) * 37) % 160;
    return r.fulfill({
      status: 200,
      contentType: "image/png",
      body: solidPng(40, 50, [60 + shade / 2, 50 + shade / 3, 40 + shade]),
    });
  });
  return w;
}

/** A paste with one PNG, the way the browser sends a screenshot from the clipboard. */
async function pasteImage(page: Page, rgb: [number, number, number]) {
  const bytes = [...solidPng(80, 100, rgb)];
  await page.evaluate((data) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(data)], "image.png", { type: "image/png" }));
    const event = new ClipboardEvent("paste", {
      clipboardData: transfer,
      bubbles: true,
      cancelable: true,
    });
    // Sent to whatever has focus, like a real ⌘V.
    (document.activeElement ?? document.body).dispatchEvent(event);
  }, bytes);
}

test.describe("Review links (round A)", () => {
  test("the links list: banner, tabs, rows, search, drafts", async ({ page }) => {
    await setup(page);
    await ready(page, "/review");
    await expect(page.getByRole("heading", { level: 1, name: "Review" })).toBeVisible();

    // The banner names the newest unseen client activity and opens that link.
    const banner = page.getByRole("status").filter({ hasText: "Doug asked for changes" });
    await expect(banner).toContainText(
      "Doug asked for changes on 1 post and left 2 notes in Week 4",
    );
    await expect(banner).toContainText("2 h ago");

    const tabs = page.getByRole("radiogroup", { name: "Show links" });
    await expect(tabs.getByRole("radio", { name: /All/ })).toContainText("3");
    await expect(tabs.getByRole("radio", { name: /Needs you/ })).toContainText("1");
    await expect(tabs.getByRole("radio", { name: /Ended/ })).toContainText("1");

    // Rows: the link with something new first; progress, chips, last from client, status.
    const rows = page.getByRole("list", { name: "Review links" }).getByRole("listitem");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText("Week 4");
    await expect(rows.nth(0)).toContainText("needs you");
    await expect(rows.nth(0)).toContainText("28 Dec to 3 Jan · 4 posts");
    await expect(rows.nth(0)).toContainText("2 of 4 approved");
    await expect(rows.nth(0)).toContainText("1 change asked");
    await expect(rows.nth(0)).toContainText("2 new notes");
    await expect(rows.nth(0)).toContainText("Doug · 2 h ago");
    await expect(rows.filter({ hasText: "Week 3" })).toContainText("All approved");
    await expect(rows.filter({ hasText: "Holiday Stories" })).toContainText("0 of 2 approved");
    await expect(rows.filter({ hasText: "Holiday Stories" })).toContainText("Not opened yet");
    await expect(rows.filter({ hasText: "Holiday Stories" })).toContainText(/Open until/);
    await expect(page.getByRole("link", { name: /2 drafts not in a link yet/ })).toBeVisible();

    await noSidewaysScroll(page);
    if (isPhone(page)) await tapTargetsOk(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page).toHaveScreenshot("review-home.png", { fullPage: true });

    // Tabs and search.
    await tabs.getByRole("radio", { name: /Needs you/ }).click();
    await expect(rows).toHaveCount(1);
    await tabs.getByRole("radio", { name: /Ended/ }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Week 1");
    await expect(rows.first()).toContainText("Ended");
    await expect(rows.first().getByRole("button", { name: /Copy link/ })).toHaveCount(0);
    await tabs.getByRole("radio", { name: /All/ }).click();
    const search = page.getByLabel("Search links or posts");
    await search.fill("first weeks");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Week 4");
    await search.fill("nothing like this");
    await expect(page.getByText("No links or posts match “nothing like this”.")).toBeVisible();
    await search.fill("");

    // The banner's button opens the link.
    await banner.getByRole("button", { name: "Open Week 4" }).click();
    await expect(page).toHaveURL(/\/review\/week-4$/);
    await expect(page.getByRole("heading", { level: 1, name: "Week 4" })).toBeVisible();
  });

  test("Copy link on a row, and the drafts row", async ({ page }) => {
    await setup(page);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await ready(page, "/review");
    await page.getByRole("button", { name: "Copy link for Holiday Stories" }).click();
    await expect(page.getByText("Copied the review link for Holiday Stories")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/r\/holiday/);

    await page.getByRole("link", { name: /2 drafts not in a link yet/ }).click();
    await expect(page).toHaveURL(/\/review\/drafts$/);
    await expect(page.getByRole("heading", { level: 1, name: "Drafts" })).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(2);
    await expect(page.getByTestId("card-status").first()).toHaveText("Draft");
  });

  test("inside a link: summary, cards, settings; a card opens the post", async ({ page }) => {
    const w = await setup(page);
    await ready(page, "/review/week-4");
    await expect(page.getByText("Open until", { exact: false }).first()).toBeVisible();
    await expect(
      page.getByText("28 Dec to 3 Jan · 4 posts · Doug opened it 2 h ago"),
    ).toBeVisible();
    await expect(page.getByText("2 of 4 approved")).toBeVisible();
    for (const chip of ["2 approved", "1 change asked", "1 to review", "2 new notes"])
      await expect(page.getByText(chip, { exact: true }).first()).toBeVisible();

    const card = (title: string) => page.getByRole("article").filter({ hasText: title });
    await expect(page.getByRole("article")).toHaveCount(4);
    await expect(card("Our Best Us").getByTestId("card-status")).toHaveText("Changes asked");
    await expect(card("Our Best Us")).toContainText(
      "Doug: “Could the gold word say appetite instead of hunger?”",
    );
    await expect(card("Our Best Us")).toContainText("1 new note");
    await expect(card("Your first weeks").getByTestId("card-status")).toHaveText("To review");
    await expect(card("What if hunger").getByTestId("card-status")).toHaveText("Approved");
    await expect(page.getByText(/Editing an approved post sends it back/)).toBeVisible();

    await noSidewaysScroll(page);
    if (isPhone(page)) await tapTargetsOk(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page).toHaveScreenshot("review-link-page.png", { fullPage: true });

    // Settings: rename and set the reviewer (saved when the field is left).
    await page.getByRole("button", { name: "Link settings" }).click();
    const menu = page.getByRole("dialog", { name: "Link settings" });
    await menu.getByLabel("Name", { exact: true }).fill("Week 4 · New year");
    await menu.getByLabel("Reviewer name").click();
    await expect.poll(() => w.links[0].name).toBe("Week 4 · New year");
    await menu.getByLabel("Reviewer name").fill("Dana");
    await menu.getByLabel("Name", { exact: true }).click();
    await expect.poll(() => w.links[0].reviewer_name).toBe("Dana");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading", { level: 1, name: "Week 4 · New year" })).toBeVisible();

    // A card opens the post in the editor; "‹ Week 4 · New year" goes back.
    await page.getByRole("link", { name: "Our Best Us, not a new us" }).click();
    await expect(page).toHaveURL(/\/review\/week-4\/p-3$/);
    await expect(page.getByRole("heading", { name: "Edit post" })).toBeVisible();
    await expect(page.getByLabel("Caption")).toHaveValue(
      "Our Best Us, not a new us. Small steps count.",
    );
    // 17 Dec: the client's notes count as seen once the Notes drawer is open, not just because the post is.
    const notesButton = page.getByRole("button", {
      name: /^Notes, \d+ open, 1 new from the client/,
    });
    await expect(page.getByTestId("notes-new")).toBeVisible();
    expect(w.reads.map((r) => r.post_id)).not.toContain("p-3");
    await notesButton.click();
    await expect(page.getByTestId("notes-drawer")).toHaveAttribute("data-open", "true");
    await expect.poll(() => w.reads.map((r) => r.post_id)).toContain("p-3");
    await expect(page.getByTestId("notes-new")).toHaveCount(0);
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByTestId("notes-drawer")).toHaveAttribute("data-open", "false");
    await expect(page.getByRole("button", { name: /^Notes, / })).toBeFocused();
    await page.getByRole("link", { name: "Week 4 · New year" }).first().click();
    await expect(page).toHaveURL(/\/review\/week-4$/);
  });

  test("paste an image on the link's page: a new post with it; paste again in the editor", async ({
    page,
  }) => {
    const w = await setup(page);
    await ready(page, "/review/week-4");
    await pasteImage(page, [220, 60, 60]);
    await expect(page).toHaveURL(/\/review\/week-4\/new$/);
    await expect(page.getByRole("heading", { name: "New post" })).toBeVisible();
    const thumbs = page.getByTestId("review-thumb");
    await expect(thumbs).toHaveCount(1);
    await expect(page.getByLabel("Review link", { exact: true })).toHaveValue("week-4");

    // ⌘V in the editor adds to the media (here with the caption focused: the image isn't typed into it).
    await page.getByLabel("Caption").click();
    await pasteImage(page, [60, 90, 200]);
    await expect(thumbs).toHaveCount(2);
    await expect(page.getByLabel("Caption")).toHaveValue("");
    await expect.poll(() => w.uploads.length).toBe(2);
    await expect(page.getByRole("progressbar")).toHaveCount(0);

    // Polish round: a new post has no platform ticked; pick one before saving.
    await page.getByRole("button", { name: "Turn on Instagram", exact: true }).click();
    // Saved: the address follows the post into its link.
    await page.getByRole("button", { name: "Add to review link" }).click();
    await expect(page.getByText("Added to Week 4")).toBeVisible();
    expect(w.inserts[0]).toMatchObject({ review_link_id: "week-4", status: "in_review" });
    await expect(page).toHaveURL(new RegExp(`/review/week-4/${w.inserts[0].id}$`));
  });

  test("Add post: a click opens a new post; browsing opens it with the files", async ({ page }) => {
    const w = await setup(page);
    await ready(page, "/review/holiday");
    // Round B2: Add post asks what to add (a post or a profile setup item).
    await page.getByRole("button", { name: "Add post" }).click();
    await page.getByRole("list", { name: "Add" }).getByRole("button", { name: /^Post/ }).click();
    await expect(page).toHaveURL(/\/review\/holiday\/new$/);
    await expect(page.getByTestId("review-thumb")).toHaveCount(0);
    await page.getByRole("link", { name: "Holiday Stories" }).first().click();
    await expect(page).toHaveURL(/\/review\/holiday$/);

    await page
      .getByTestId("add-post-input")
      .setInputFiles([
        { name: "a.png", mimeType: "image/png", buffer: solidPng(80, 100, [60, 160, 90]) },
      ]);
    await expect(page).toHaveURL(/\/review\/holiday\/new$/);
    await expect(page.getByTestId("review-thumb")).toHaveCount(1);
    await expect.poll(() => w.uploads.length).toBe(1);
  });

  // Round B2 (decision 6, Fatima's answer 2) + overnight 1.1: a profile setup item holds every part of one
  // platform's profile (banner, profile picture, bio), each optional, no date.
  test("Profile setup: a whole LinkedIn profile, checked and saved without a date", async ({
    page,
  }) => {
    const w = await setup(page);
    await ready(page, "/review/holiday");
    await page.getByRole("button", { name: "Add post" }).click();
    await page
      .getByRole("list", { name: "Add" })
      .getByRole("button", { name: /^Profile setup/ })
      .click();
    await expect(page).toHaveURL(/\/review\/holiday\/new\?kind=profile$/);
    await expect(page.getByRole("heading", { name: "New profile setup" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Platform" })).toHaveValue("linkedin");
    await expect(page.getByText("How the page looks on LinkedIn")).toBeVisible();
    const add = page.getByRole("button", { name: "Add to review link" });
    await expect(add).toBeDisabled();
    await expect(page.getByTestId("save-reason")).toContainText("Add at least one part");
    await expect(page.getByText("Goes live", { exact: true })).toBeVisible();
    await expect(page.getByText("When the client approves")).toBeVisible();

    await page
      .getByTestId("profile-file-banner")
      .setInputFiles([
        { name: "b.png", mimeType: "image/png", buffer: solidPng(1128, 191, [40, 60, 90]) },
      ]);
    await page
      .getByTestId("profile-file-avatar")
      .setInputFiles([
        { name: "a.png", mimeType: "image/png", buffer: solidPng(400, 400, [200, 90, 60]) },
      ]);
    await page.getByLabel("Bio", { exact: true }).fill("Physician-led weight care, online.");
    const checks = page.getByTestId("profile-checks");
    await expect(checks).toContainText("Banner fits 1128 × 191");
    await expect(checks).toContainText("Profile picture is square");
    await expect(checks).toContainText("Bio fits (34 of 120)");
    // All three parts show on the page at once.
    await expect(page.getByTestId("new-part")).toHaveCount(3);
    await expect.poll(() => w.uploads.length).toBe(2);
    await expect(add).toBeEnabled();
    await noSidewaysScroll(page);
    if (isPhone(page)) await tapTargetsOk(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page).toHaveScreenshot("review-profile-new.png", { fullPage: true });

    await page.getByRole("radio", { name: "Phone" }).click();
    await expect(page.getByRole("figure", { name: "LinkedIn page, on a phone" })).toBeVisible();

    await add.click();
    await expect(page.getByText("Added to Holiday Stories")).toBeVisible();
    expect(w.inserts[0]).toMatchObject({
      kind: "profile",
      caption: "Physician-led weight care, online.",
      goes_live_at: null,
      review_link_id: "holiday",
      status: "in_review",
      platforms: ["linkedin"],
      formats: { linkedin: "profile" },
    });
    expect((w.inserts[0].media as { part: string }[]).map((m) => m.part)).toEqual([
      "banner",
      "avatar",
    ]);
    await expect(page).toHaveURL(new RegExp(`/review/holiday/${w.inserts[0].id}$`));
    await expect(page.getByRole("heading", { name: "Edit profile setup" })).toBeVisible();

    // On the link's page it says "Profile setup · LinkedIn" where a post says its date.
    await page.getByRole("link", { name: "Holiday Stories" }).first().click();
    await expect(page.getByText("Profile setup · LinkedIn").first()).toBeVisible();
    await expect(page.getByText("LinkedIn profile").first()).toBeVisible();
  });

  test("Profile setup: TikTok has no banner, and a bio over 80 characters can't be saved", async ({
    page,
  }) => {
    const w = await setup(page);
    await ready(page, "/review/holiday/new?kind=profile");
    await page.getByRole("combobox", { name: "Platform" }).selectOption("tiktok");
    await expect(page.getByTestId("profile-file-banner")).toHaveCount(0);
    await expect(page.getByTestId("profile-file-avatar")).toHaveCount(1);
    const bio = page.getByLabel("Bio", { exact: true });
    await bio.fill("a".repeat(81));
    await expect(page.getByTestId("save-reason")).toContainText(
      "TikTok bios take up to 80 characters. This one has 81",
    );
    await expect(page.getByRole("button", { name: "Add to review link" })).toBeDisabled();
    await bio.fill("Physician-led weight care, online.");
    await expect(page.getByTestId("profile-checks")).toContainText("Bio fits (34 of 80)");
    await expect(page.getByTestId("new-part")).toContainText("Physician-led weight care, online.");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    expect(w.inserts[0]).toMatchObject({
      kind: "profile",
      caption: "Physician-led weight care, online.",
      media: [],
      goes_live_at: null,
      platforms: ["tiktok"],
    });
  });

  // Overnight 1.2: Delete from a card's ⋯ menu and from the editor; our confirm, files removed too.
  test("Delete a post from its card, and one from the editor", async ({ page }) => {
    const w = await setup(page);
    await ready(page, "/review/week-4");
    const card = (title: string) => page.getByRole("article").filter({ hasText: title });
    await card("Your first weeks")
      .getByRole("button", { name: /^More for/ })
      .click();
    await page.getByRole("button", { name: "Delete post" }).click();
    const confirm = page.getByRole("dialog", { name: /^Delete “Your first weeks/ });
    await expect(confirm).toContainText("The client stops seeing it on the link.");
    if (isPhone(page)) await tapTargetsOk(page);
    await expect(confirm).toHaveScreenshot("review-delete-confirm.png");
    await confirm.getByRole("button", { name: "Delete post" }).click();
    await expect(page.getByText("Post deleted")).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(3);
    expect(w.deleted).toEqual(["p-4"]);
    expect(w.removed).toEqual([`${CLIENT}/p-4/1.jpg`]);

    // In the editor: the header's ⋯ menu; back to the link once it's gone.
    await page.getByRole("link", { name: "Our Best Us, not a new us" }).click();
    await expect(page.getByRole("heading", { name: "Edit post" })).toBeVisible();
    await page.getByRole("button", { name: "More for this post" }).click();
    await page.getByRole("button", { name: "Delete post" }).click();
    await page
      .getByRole("dialog", { name: /^Delete “Our Best Us/ })
      .getByRole("button", { name: "Delete post" })
      .click();
    await expect(page).toHaveURL(/\/review\/week-4$/);
    await expect(page.getByRole("article")).toHaveCount(2);
    expect(w.deleted).toEqual(["p-4", "p-3"]);
  });

  // Overnight 1.2: leaving with unsaved changes asks Save / Discard / Keep editing, by any way out.
  test("Leaving with unsaved changes: Keep editing, Save, Discard", async ({ page }) => {
    const w = await setup(page);
    await ready(page, "/review/week-4/p-3");
    const caption = page.getByLabel("Caption");
    await caption.fill("Our Best Us. Edited.");
    await page.getByRole("link", { name: "Week 4" }).first().click();
    const leave = page.getByRole("dialog", { name: "Save your changes?" });
    await expect(leave).toBeVisible();
    if (isPhone(page)) await tapTargetsOk(page);
    await expect(leave).toHaveScreenshot("review-leave.png");
    await leave.getByRole("button", { name: "Keep editing" }).click();
    await expect(leave).toBeHidden();
    await expect(caption).toHaveValue("Our Best Us. Edited.");

    // Save: it saves as it was (in review) and goes on to the link.
    await page.getByRole("link", { name: "Week 4" }).first().click();
    await leave.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(/\/review\/week-4$/);
    expect(w.inserts.at(-1)).toMatchObject({
      id: "p-3",
      caption: "Our Best Us. Edited.",
      status: "in_review",
    });

    // The browser's Back is caught too; Discard goes back without saving.
    await page.getByRole("link", { name: "Your first weeks" }).click();
    await expect(page.getByRole("heading", { name: "Edit post" })).toBeVisible();
    await page.getByLabel("Caption").fill("Not this");
    const saves = w.inserts.length;
    await page.goBack();
    await expect(leave).toBeVisible();
    await leave.getByRole("button", { name: "Discard changes" }).click();
    await expect(page).toHaveURL(/\/review\/week-4$/);
    expect(w.inserts.length).toBe(saves);
  });

  test("New link opens it, with the last reviewer's name", async ({ page }) => {
    const w = await setup(page);
    await ready(page, "/review");
    await page.getByRole("button", { name: "New link" }).click();
    const dialog = page.getByRole("dialog", { name: "New review link" });
    await dialog.getByLabel("Name").fill("Week 5");
    await dialog.getByRole("button", { name: "Make link" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Week 5" })).toBeVisible();
    expect(w.linkInserts[0]).toMatchObject({ name: "Week 5", reviewer_name: "Doug" });
    await expect(page.getByText("0 posts · Not opened yet")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add post" })).toBeVisible();
  });

  test("Overnight 1.4: a link with nothing to send, a failed upload, offline", async ({ page }) => {
    const w = await setup(page);
    await ready(page, "/review");
    await page.getByRole("button", { name: "New link" }).click();
    const dialog = page.getByRole("dialog", { name: "New review link" });
    await dialog.getByLabel("Name").fill("Week 5");
    await dialog.getByRole("button", { name: "Make link" }).click();

    // Nothing in it: Blip says what to do, and Send to client waits.
    const strip = page.getByTestId("not-sent");
    await expect(strip).toContainText("Nothing to send yet");
    await expect(strip).toContainText("preview them as Doug and send the link");
    await expect(page.getByRole("button", { name: "Send to client" })).toBeDisabled();
    await noSidewaysScroll(page);
    if (isPhone(page)) await tapTargetsOk(page);
    await expect(page).toHaveScreenshot("review-link-empty.png");

    // A file that doesn't upload says why, in words, and the post can't be added until it's removed.
    await page.getByRole("button", { name: "Add post" }).click();
    await page.getByRole("list", { name: "Add" }).getByRole("button", { name: /^Post/ }).click();
    await expect(page.getByRole("heading", { name: "New post" })).toBeVisible();
    await page.getByRole("button", { name: "Turn on Instagram", exact: true }).click();
    const failing = (r: Route) =>
      r.request().method() === "PUT" ? r.fulfill(json({ error: "boom" }, 500)) : r.fallback();
    await page.route("**/storage/v1/object/upload/sign/review-media/**", failing);
    const photo = {
      name: "photo.png",
      mimeType: "image/png",
      buffer: solidPng(80, 100, [200, 120, 80]),
    };
    await page.getByTestId("review-file-input").setInputFiles(photo);
    const failed = page.getByTestId("upload-failed");
    await expect(failed).toHaveText(
      "1 file didn’t upload: The upload didn’t finish. Try again. Remove it and add it again.",
    );
    await expect(page.getByText("Didn’t upload", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Add to review link" })).toBeDisabled();
    await expect(page.getByText("Remove the files that didn’t upload").first()).toBeAttached();
    await page
      .getByRole("button", { name: /^Remove / })
      .first()
      .click();
    await expect(failed).toHaveCount(0);
    expect(w.uploads).toEqual([]);
    // Added again once the connection is back: it uploads.
    await page.unroute("**/storage/v1/object/upload/sign/review-media/**", failing);
    await page.getByTestId("review-file-input").setInputFiles(photo);
    await expect(page.getByTestId("review-thumb")).toHaveCount(1);
    await expect(page.getByRole("progressbar")).toHaveCount(0);
    expect(w.uploads).toHaveLength(1);

    // Offline: the save says so, and nothing on screen is lost; back online it saves.
    await page.getByLabel("Main caption").fill("Small steps count.");
    await page.context().setOffline(true);
    await page.getByRole("button", { name: "Save draft" }).click();

    await expect(page.getByText(/You’re offline\. Nothing on screen is lost/)).toBeVisible();
    await expect(page.getByLabel("Main caption")).toHaveValue("Small steps count.");
    await page.context().setOffline(false);
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    expect(w.inserts.at(-1)).toMatchObject({ caption: "Small steps count.", status: "draft" });
  });

  test("no links yet", async ({ page }) => {
    const w = world();
    w.links = [];
    w.posts = [];
    w.comments = [];
    await setup(page, w);
    await ready(page, "/review");
    await expect(page.getByRole("heading", { name: "No review links yet" })).toBeVisible();
    await noSidewaysScroll(page);
    await expect(page).toHaveScreenshot("review-home-empty.png");
  });

  test("an unknown link says so", async ({ page }) => {
    await setup(page);
    await ready(page, "/review/no-such-link");
    await expect(page.getByRole("heading", { name: "This link isn’t here" })).toBeVisible();
  });
});

test.describe("Polish round (links)", () => {
  test("17 Dec: the last row's ⋯ menu is never cut off; it opens upwards at the bottom", async ({
    page,
  }) => {
    await setup(page);
    await ready(page, "/review");
    const button = page.getByRole("button", { name: /^More for/ }).last();
    await button.evaluate((el) => el.scrollIntoView({ block: "end" }));
    // The page is short: make the window end just under the last row, as on a long list.
    const b = (await button.boundingBox())!;
    await page.setViewportSize({
      width: page.viewportSize()!.width,
      height: Math.ceil(b.y + b.height + 24),
    });
    await button.evaluate((el) => el.scrollIntoView({ block: "end" }));
    await button.click();
    const label = (await button.getAttribute("aria-label"))!;
    const menu = page.getByRole("list", { name: label });
    await expect(menu).toBeVisible();
    expect(await menu.evaluate((el) => el.matches(":popover-open"))).toBe(true);
    const box = (await menu.boundingBox())!;
    const view = page.viewportSize()!;
    // Above when the room under the button is too small (the window ends under the last row; on phones the page
    // has room under it for the tab bar, so there it may still open below).
    const under = (await button.boundingBox())!;
    const roomBelow = view.height - (under.y + under.height) - 4 - 8;
    await expect(menu).toHaveAttribute("data-side", roomBelow >= box.height ? "below" : "above");
    if (!isPhone(page)) await expect(menu).toHaveAttribute("data-side", "above");
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(view.height);
    expect(box.x + box.width).toBeLessThanOrEqual(view.width);
    // Nothing on the page is drawn over it: its item is what's under the pointer.
    const item = menu.getByRole("button", { name: "Delete link" });
    const at = (await item.boundingBox())!;
    expect(
      await item.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), {
        x: at.x + at.width / 2,
        y: at.y + at.height / 2,
      }),
    ).toBe(true);
    // Esc closes it, focus back on ⋯.
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(button).toBeFocused();
  });

  test("delete a link from its row or its settings: our own confirm, with its posts", async ({
    page,
  }) => {
    const w = await setup(page);
    await ready(page, "/review");
    await page.getByRole("button", { name: "More for “Week 4”" }).first().click();
    await page
      .getByRole("list", { name: "More for “Week 4”" })
      .getByRole("button", { name: "Delete link" })
      .click();
    const confirm = page.getByRole("dialog", { name: "Delete “Week 4”?" });
    await expect(confirm).toContainText("Its 4 posts go with it");
    await expect(confirm).toContainText("The client’s link stops working.");
    await expect(page).toHaveScreenshot("delete-link.png");
    // Cancel keeps it.
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(confirm).toBeHidden();
    expect(w.linkDeletes).toEqual([]);
    await page.getByRole("button", { name: "More for “Week 4”" }).first().click();
    await page
      .getByRole("list", { name: "More for “Week 4”" })
      .getByRole("button", { name: "Delete link" })
      .click();
    await confirm.getByRole("button", { name: "Delete link and 4 posts" }).click();
    await expect(page.getByText("Deleted “Week 4”")).toBeVisible();
    expect(w.linkDeletes).toEqual(["week-4"]);
    // Each post's files went from storage first.
    expect(w.removed.flat().filter((path) => path.includes("/p-")).length).toBe(4);
    await expect(page.getByRole("link", { name: /^Week 4/ })).toHaveCount(0);

    // From inside a link: Link settings › Delete link…, then back to the list.
    await ready(page, "/review/holiday");
    await page.getByRole("button", { name: "Link settings" }).click();
    await page.getByRole("button", { name: "Delete link…" }).click();
    const second = page.getByRole("dialog", { name: "Delete “Holiday Stories”?" });
    await second.getByRole("button", { name: /^Delete link/ }).click();
    await expect(page).toHaveURL(/\/review$/);
    expect(w.linkDeletes).toEqual(["week-4", "holiday"]);
  });

  test("rename a link by clicking its name: Enter saves, Esc cancels", async ({ page }) => {
    const w = await setup(page);
    await ready(page, "/review/week-4");
    await page.getByRole("button", { name: "Week 4, rename" }).click();
    const name = page.getByRole("textbox", { name: "Link name" });
    await expect(name).toBeFocused();
    await name.fill("Something else");
    await name.press("Escape");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Week 4");
    expect(w.links.find((l) => l.id === "week-4")!.name).toBe("Week 4");

    await page.getByRole("button", { name: "Week 4, rename" }).click();
    await name.fill("Week 4 · New year");
    await name.press("Enter");
    await expect(page.getByText("Renamed to Week 4 · New year")).toBeVisible();
    await expect.poll(() => w.links.find((l) => l.id === "week-4")!.name).toBe("Week 4 · New year");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Week 4 · New year");
    if (isPhone(page)) await tapTargetsOk(page);
  });
});
