import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { deflateSync } from "node:zlib";
import {
  decideTargets,
  staleVersions,
  type VersionStatus,
  versionsReset,
} from "../supabase/functions/_shared/review-versions";
import {
  canChangeNote,
  clientNotes,
  keyHash,
  markMine,
  NOTE_KEY_RE,
  postFromVersions,
} from "../supabase/functions/review-public/logic";
import { NEW_LINK_CONTACTS } from "../src/lib/agency";
import {
  noSidewaysScroll,
  ready,
  roundsOf,
  SENT_AT,
  signInAs,
  storedLink,
  storedPost,
  stubRounds,
  stubSupabase,
  tapTargetsOk,
} from "./helpers";

/*
 * Review, Part 2 (Figma 22a / 22b / 22c, 11 Dec 2026): the client's review link. One in-memory "database" is
 * shared by the team's page (rest/v1 review_* stubs) and the client's page (the review-public function stub),
 * so what the client does on /r/:token shows up for the team. The client's page runs in its own browser
 * context with no session, the way a client opens it.
 */
const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});
const CLIENT = "client-1";
const TOKEN = "Ab3_x".repeat(8) + "Q-z"; // 43 URL-safe characters, like a real one
const MEDIA = "https://media.example.test";

type Row = Record<string, unknown>;
type Db = {
  links: Row[];
  posts: Row[];
  comments: Row[];
  reads: Row[];
  calls: Row[];
  /** Round C: send_review_round / send_review_update calls. */
  sends: Row[];
  /** Round F: what review-public `profile` answers per platform (none: no pulled posts, nothing approved). */
  grid?: Record<string, Row>;
};

const link = (over: Row = {}): Row => ({
  id: "link-4",
  client_id: CLIENT,
  name: "OBU · Week 4",
  created_at: "2026-12-09T10:00:00Z",
  share_token: TOKEN,
  expires_at: "2030-01-10T04:59:00.000Z",
  revoked_at: null,
  ...over,
});
const post = (id: string, title: string, goesLive: string, rgb: string, over: Row = {}): Row => ({
  id,
  client_id: CLIENT,
  review_link_id: "link-4",
  caption: `${title}. Small steps count. #OurBestUs`,
  platforms: ["instagram", "facebook"],
  media: [{ path: `${CLIENT}/${id}/${rgb}.png`, type: "image", width: 1080, height: 1350 }],
  goes_live_at: goesLive,
  status: "in_review",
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
  created_at: "2026-12-09T12:00:00Z",
  updated_at: "2026-12-09T12:00:00Z",
  ...over,
});

const freshDb = (): Db => ({
  links: [link()],
  // Stored as the database keeps them: a row per version (storedPost), each with its own status.
  posts: [
    post("p-1", "Hunger was never the problem", "2026-12-14T17:00:00.000Z", "blue"),
    post("p-2", "Small steps", "2026-12-16T17:00:00.000Z", "green"),
    post("p-3", "Walk it off", "2026-12-18T17:00:00.000Z", "red"),
  ].map(storedPost),
  comments: [],
  reads: [],
  calls: [],
  sends: [],
});

const COLOURS: Record<string, [number, number, number]> = {
  blue: [60, 90, 200],
  green: [60, 160, 90],
  red: [220, 60, 60],
};
const colourOf = (path: string) => COLOURS[path.split("/").pop()!.replace(".png", "")] ?? [0, 0, 0];

/** The media files themselves (team: signed review-media URLs; client: the function's signed URLs). */
async function stubMedia(target: Page | BrowserContext) {
  await target.route(`${MEDIA}/**`, (r) =>
    r.fulfill({
      status: 200,
      contentType: "image/png",
      body: solidPng(colourOf(new URL(r.request().url()).pathname), 40, 50),
    }),
  );
}

/** A stored version's status in the stub, as the function keeps it (review_versions rows). */
type VersionRow = Row & { platform: string; status: VersionStatus; updated_at: string };
const versionsOf = (p: Row) => p.versions as VersionRow[];

/**
 * The client's side: everything goes through review-public (load / comment / decide). Round B2: the posts are
 * stored as the database keeps them (storedPost: one row per version), and the answers are built and checked with
 * the function's own rules (postFromVersions, decideTargets, staleVersions), so the stub can't drift from them.
 */
async function stubPublic(target: BrowserContext, db: Db) {
  await stubMedia(target);
  await target.route("**/functions/v1/review-public", async (r) => {
    const body = r.request().postDataJSON() as Row;
    db.calls.push(body);
    // Polish round: the device's key, hashed as the function does (`mine`, and who may change a note).
    const myHash =
      typeof body.note_key === "string" && NOTE_KEY_RE.test(body.note_key)
        ? await keyHash(body.note_key)
        : null;
    const l = db.links.find((x) => x.share_token === body.token);
    const ended = !l || l.revoked_at != null || Date.parse(String(l.expires_at)) <= Date.now();
    // Round E: an ended link still says its name and the client's logos (load only); an unknown token says nothing.
    if (ended)
      return r.fulfill(
        json(
          l && body.action === "load"
            ? {
                error: "link_ended",
                link: { name: l.name },
                client: { name: "OBU Health", logo: null, wordmark: null },
              }
            : { error: "link_ended" },
          404,
        ),
      );
    // Round C: only posts sent to the client, and only the notes it may see (the function's own rule). Overnight
    // 1.3: the team's preview of a Round 1 link shows the posts not sent yet, as a draft (the stub trusts the flag).
    const current = String(storedLink(l).current_round_id);
    const draft = body.action === "load" && body.preview === true && current.endsWith(":r1");
    const onLink = db.posts.filter(
      (p) => p.review_link_id === l.id && p.status === "in_review" && (draft || p.sent_at),
    );
    const visible = (postId: unknown) =>
      clientNotes(
        db.comments
          .filter((c) => c.post_id === postId)
          .map((c) => ({
            ...c,
            id: String(c.id),
            round_id: (c.round_id as string | null | undefined) ?? `${l.id}:r2`,
            parent_id: (c.parent_id as string | null | undefined) ?? null,
            hidden_from_client: c.hidden_from_client === true,
            client_key_hash: (c.client_key_hash as string | null | undefined) ?? null,
          })),
        roundsOf([l]) as { id: string; number: number; kind: "internal" | "client" }[],
        current,
      ).map((c) => markMine(c, myHash));
    const publicMedia = (list: Row[], key: string) =>
      list.map((m, i) => ({
        key: `${key}:${i}`,
        type: m.type,
        width: m.width,
        height: m.height,
        ...(m.type === "pdf" ? { pages: m.pages ?? null } : {}),
        ...(m.part ? { part: m.part } : {}),
        url: `${MEDIA}/${m.path}`,
      }));

    if (body.action === "load") {
      // Round A: the first load records the open (a team preview doesn't; the stub trusts the flag).
      if (body.opened === true && body.preview !== true)
        Object.assign(l, {
          client_opened_at: new Date().toISOString(),
          client_opened_name: body.name ?? null,
        });
      return r.fulfill(
        json({
          ...(draft ? { preview: "draft" } : {}),
          link: {
            name: l.name,
            expires_at: l.expires_at,
            reviewer_name: (l.reviewer_name as string | undefined) ?? null,
          },
          client: {
            name: "OBU Health",
            handles: { instagram: "obuhealth", facebook: "OBU Health", linkedin: "OBU Health" },
            logo: null,
            wordmark: null,
            website: "obuhealth.com",
          },
          posts: onLink.map((p) => {
            const { own, thread, ...fromVersions } = postFromVersions(
              versionsOf(p) as unknown as Parameters<typeof postFromVersions>[0],
            );
            return {
              id: p.id,
              title: p.title,
              caption: p.caption,
              media: publicMedia(p.media as Row[], String(p.id)),
              goes_live_at: p.goes_live_at,
              kind: p.kind ?? "post",
              ...fromVersions,
              thread: thread.map((part, n) => ({
                text: part.text,
                media: publicMedia(part.media as unknown as Row[], `${p.id}:t${n}`),
              })),
              own_media: Object.fromEntries(
                own.map((o) => [
                  o.platform,
                  publicMedia(o.media as unknown as Row[], `${p.id}:${o.platform}`),
                ]),
              ),
              comments: visible(p.id),
            };
          }),
        }),
      );
    }

    // Round F: the grid only for a platform a post on the link has (as the function does).
    if (body.action === "profile") {
      if (!onLink.some((p) => versionsOf(p).some((v) => v.platform === body.platform)))
        return r.fulfill(json({ error: "post_not_found" }, 404));
      return r.fulfill(
        json(
          db.grid?.[String(body.platform)] ?? {
            pulled_at: null,
            followers: null,
            real: [],
            approved: [],
          },
        ),
      );
    }

    // Polish round: the client edits or deletes their own note (the function's rule, canChangeNote).
    if (body.action === "edit_note" || body.action === "delete_note") {
      const note = db.comments.find((c) => c.id === body.note_id);
      if (!note || !onLink.some((x) => x.id === note.post_id))
        return r.fulfill(json({ error: "note_not_found" }, 404));
      const may = canChangeNote(
        {
          author_kind: note.author_kind as "team" | "client",
          client_key_hash: (note.client_key_hash as string | null | undefined) ?? null,
          round_id: (note.round_id as string | null | undefined) ?? `${l.id}:r2`,
          parent_id: (note.parent_id as string | null | undefined) ?? null,
          resolved_at: (note.resolved_at as string | null | undefined) ?? null,
        },
        myHash ?? "",
        current,
        db.comments
          .filter((c) => c.parent_id === note.id)
          .map((c) => ({ author_kind: c.author_kind as "team" | "client" })),
      );
      if (may === "not_yours") return r.fulfill(json({ error: "not_yours" }, 403));
      if (may === "locked") return r.fulfill(json({ error: "locked" }, 409));
      if (body.action === "delete_note") {
        db.comments = db.comments.filter((c) => c.id !== note.id && c.parent_id !== note.id);
        return r.fulfill(json({ deleted: note.id }));
      }
      Object.assign(note, { body: String(body.body).trim(), edited_at: new Date().toISOString() });
      return r.fulfill(json({ comment: visible(note.post_id).find((x) => x.id === note.id) }));
    }

    const p = onLink.find((x) => x.id === body.post_id);
    if (!p) return r.fulfill(json({ error: "post_not_found" }, 404));
    if (body.website) return r.fulfill(json({ comment: null, post: null }));
    const versions = versionsOf(p);
    const has = (platform: unknown) => versions.some((v) => v.platform === platform);
    const addComment = (text: string, platform: unknown) => {
      const c = {
        id: `c-${db.comments.length + 1}`,
        post_id: p.id,
        author_name: body.name,
        author_kind: "client",
        body: text,
        slide: body.slide ?? 0,
        pin_x: body.pin_x ?? null,
        pin_y: body.pin_y ?? null,
        box_w: body.box_w ?? null,
        box_h: body.box_h ?? null,
        view: body.view ?? null,
        // A platform the post doesn't have is saved as the whole post's note (as the function does).
        platform: has(platform) ? platform : null,
        parent_id: null,
        round_id: current,
        hidden_from_client: false,
        client_key_hash: myHash,
        resolved_at: null,
        created_at: new Date().toISOString(),
      };
      db.comments.push(c);
      return visible(p.id).find((x) => x.id === c.id) ?? null;
    };
    if (body.action === "comment")
      return r.fulfill(json({ comment: addComment(String(body.body), body.platform) }));

    const decision = body.decision as "approved" | "changes";
    const targets = decideTargets(versions, String(body.platform), decision);
    if ("error" in targets)
      return r.fulfill(json({ error: "bad_request", field: targets.error }, 400));
    if (
      staleVersions(versions, targets.platforms, (body.seen ?? {}) as Record<string, string>).length
    )
      return r.fulfill(json({ error: "stale" }, 409));
    const at = new Date().toISOString();
    for (const v of versions)
      if (targets.platforms.includes(v.platform))
        Object.assign(v, {
          status: decision,
          decided_by_name: body.name,
          decided_at: at,
          changed_after_approval: false,
          updated_at: at,
        });
    const note = String(body.note ?? "").trim();
    const comment = note ? addComment(note, body.platform === "all" ? null : body.platform) : null;
    const {
      client_status,
      decided_by_name,
      decided_at,
      changed_after_approval,
      versions: now,
    } = postFromVersions(versions as unknown as Parameters<typeof postFromVersions>[0]);
    return r.fulfill(
      json({
        post: { client_status, decided_by_name, decided_at, changed_after_approval, versions: now },
        comment,
      }),
    );
  });
}

/** The team's side: signed in, reading the review tables (RLS team-only in the real thing). */
async function stubTeam(page: Page, db: Db) {
  await stubSupabase(page);
  await signInAs(page);
  await stubMedia(page);
  const idOf = (url: string) => new URL(url).searchParams.get("id")?.replace("eq.", "");

  await page.route("**/rest/v1/review_links**", (r) => {
    const req = r.request();
    if (req.method() === "PATCH") {
      const l = db.links.find((x) => x.id === idOf(req.url()))!;
      Object.assign(l, req.postDataJSON());
      return r.fulfill(json(storedLink(l)));
    }
    return r.fulfill(json(db.links.map(storedLink)));
  });
  await stubRounds(page, () => db.links);
  await page.route("**/rest/v1/rpc/new_review_token", (r) => {
    const l = db.links.find((x) => x.id === (r.request().postDataJSON() as Row).p_link)!;
    Object.assign(l, {
      share_token: "N".repeat(43),
      expires_at: "2030-01-10T04:59:00.000Z",
      revoked_at: null,
    });
    return r.fulfill(json([storedLink(l)]));
  });
  await page.route("**/rest/v1/review_posts**", (r) =>
    r.request().method() === "GET" ? r.fulfill(json(db.posts.map(storedPost))) : r.fallback(),
  );
  // Round C: Send to client / Send again (send_review_round) and Send update (send_review_update), as the SQL does.
  const roundNumber = (l: Row) => Number(String(storedLink(l).current_round_id).split(":r").pop());
  const sendUnsent = (linkId: unknown) => {
    const unsent = db.posts.filter(
      (p) => p.review_link_id === linkId && p.status === "in_review" && !p.sent_at,
    );
    for (const p of unsent) p.sent_at = new Date().toISOString();
    return unsent.length;
  };
  await page.route("**/rest/v1/rpc/send_review_round", (r) => {
    const body = r.request().postDataJSON() as Row;
    db.sends.push(body);
    const l = db.links.find((x) => x.id === body.p_link)!;
    const next = roundNumber(l) + 1;
    delete l.round;
    l.current_round_id = `${l.id}:r${next}`;
    return r.fulfill(json([{ round_number: next, posts_sent: sendUnsent(l.id) }]));
  });
  await page.route("**/rest/v1/rpc/send_review_update", (r) => {
    const body = r.request().postDataJSON() as Row;
    db.sends.push(body);
    const l = db.links.find((x) => x.id === body.p_link)!;
    if (roundNumber(l) < 2)
      return r.fulfill(json({ code: "P0001", message: "not_with_client" }, 400));
    return r.fulfill(json(sendUnsent(l.id)));
  });
  await page.route("**/rest/v1/review_comments**", (r) => {
    const req = r.request();
    if (req.method() === "POST") {
      const body = req.postDataJSON() as Row;
      // As the database's trigger: a reply takes its note's round, platform and view; a note, its link's round.
      const parent = db.comments.find((x) => x.id === body.parent_id);
      const post = db.posts.find((x) => x.id === body.post_id);
      const link = db.links.find((x) => x.id === post?.review_link_id);
      const c = {
        id: `c-${db.comments.length + 1}`,
        slide: 0,
        pin_x: null,
        pin_y: null,
        box_w: null,
        box_h: null,
        view: null,
        parent_id: null,
        hidden_from_client: false,
        resolved_at: null,
        created_at: new Date().toISOString(),
        author_kind: "team",
        created_by: ME,
        ...body,
        round_id: parent
          ? parent.round_id
          : link
            ? String(storedLink(link).current_round_id)
            : null,
        ...(parent ? { platform: parent.platform, view: parent.view } : {}),
      };
      db.comments.push(c);
      return r.fulfill(json(c, 201));
    }
    if (req.method() === "PATCH") {
      const c = db.comments.find((x) => x.id === idOf(req.url()))!;
      Object.assign(c, req.postDataJSON());
      return r.fulfill(json(c));
    }
    return r.fulfill(json(db.comments));
  });
  await page.route("**/rest/v1/review_reads**", (r) => {
    const req = r.request();
    if (req.method() === "GET") return r.fulfill(json(db.reads));
    const body = req.postDataJSON() as Row;
    db.reads = db.reads.filter((x) => x.post_id !== body.post_id).concat(body);
    return r.fulfill({ status: 201, body: "" });
  });
  // Signing (POST) answers as Storage does: a URL relative to /storage/v1, which the client completes. The file
  // itself (GET) is a small solid PNG.
  await page.route("**/storage/v1/object/sign/review-media**", (r) => {
    if (r.request().method() === "GET")
      return r.fulfill({
        status: 200,
        contentType: "image/png",
        body: solidPng(colourOf(new URL(r.request().url()).pathname), 40, 50),
      });
    const { paths } = r.request().postDataJSON() as { paths: string[] };
    return r.fulfill(
      json(
        paths.map((p) => ({
          path: p,
          signedURL: `/object/sign/review-media/${p}?token=t`,
          error: null,
        })),
      ),
    );
  });
}

/** A signed-out browser at this project's size, the way the client opens the link. */
async function clientPage(
  browser: Browser,
  info: TestInfo,
  db: Db,
  { tour = false }: { tour?: boolean } = {},
): Promise<Page> {
  const { viewport, isMobile, hasTouch, deviceScaleFactor, userAgent, baseURL } = info.project.use;
  const context = await browser.newContext({
    viewport,
    isMobile,
    hasTouch,
    deviceScaleFactor,
    userAgent,
    baseURL,
  });
  await stubPublic(context, db);
  // Polish round: the guided tour shows once after the intro. The other tests start as someone who has seen it
  // (its own test passes `tour: true`).
  if (!tour)
    await context.addInitScript(() => {
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        return key.startsWith("30reach.review.tour.") ? "1" : get.call(this, key);
      };
    });
  return context.newPage();
}

const isWide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1200;
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

/** 17 Dec: the editor's notes are in a drawer, closed at first. Opens it with the header's Notes button. */
async function openNotes(page: Page) {
  const drawer = page.getByTestId("notes-drawer");
  if ((await drawer.getAttribute("data-open")) !== "true")
    await page.getByRole("button", { name: /^Notes, \d+ open/ }).click();
  await expect(drawer).toHaveAttribute("data-open", "true");
  return page.getByRole("region", { name: "Notes" });
}
/** Round E: one post at a time at every size (the page's main area). */
const postArea = (page: Page) => page.locator("main");

/** Opens the link; the intro (23g) is started unless `intro` says to leave it open. */
async function openAsClient(page: Page, token = TOKEN, { intro = false } = {}) {
  await page.goto(`/r/${token}`);
  const start = page.getByRole("button", { name: "Start with post 1" });
  await expect(page.locator("h1, #intro-title").first()).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  if (!intro && (await start.isVisible())) {
    await start.click();
    await expect(start).toBeHidden();
  }
}

/** The client's notes panel (desktop) for a platform. */
const notesOn = (page: Page, platform: string) =>
  page.getByRole("complementary", { name: `Notes on ${platform}` });

test.describe("Review link (client)", () => {
  test("copy the link, the client pins a note and approves, the team sees it", async ({
    page,
    browser,
  }, info) => {
    // Two browsers and the whole flow: ~13 s alone, more when the suite runs in parallel.
    test.slow();
    const db = freshDb();
    db.links = [link({ reviewer_name: "Dana Reyes" })];
    await stubTeam(page, db);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);

    // Team: copy the review link from the link's page.
    await ready(page, "/review/link-4");
    await page.getByRole("button", { name: "Copy link", exact: true }).click();
    await expect(page.getByText("Copied the review link for OBU · Week 4")).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(new RegExp(`/r/${TOKEN}$`));

    // Client: opens it signed out. 23g first: who it's from, how many posts, the 3 steps.
    const client = await clientPage(browser, info, db);
    const token = new URL(copied).pathname.slice(3);
    await openAsClient(client, token, { intro: true });
    const intro = client.getByRole("dialog", { name: "Hi Dana, OBU · Week 4 is ready for you" });
    await expect(intro).toBeVisible();
    await expect(intro).toContainText("Posts for 14 Dec to 18 Dec");
    await expect(intro.getByRole("listitem")).toHaveText([
      /Look\s+in the feed, on the profile and opened/,
      /Point\s+click a spot or drag a box to leave a note/,
      /Decide\s+approve each platform, or ask for changes/,
    ]);
    await expect(intro.getByText("3 posts · about 4 min").first()).toBeAttached();
    await expect(client).toHaveScreenshot("client-intro.png");
    await intro.getByRole("button", { name: "Start with post 1" }).click();
    await expect(intro).toBeHidden();
    // Once per link on this device.
    await client.reload();
    await client.locator("h1").first().waitFor();
    await expect(client.getByRole("dialog", { name: /is ready for you/ })).toHaveCount(0);

    // The top bar: both brands, the week and dates, "Post 1 of 3", the private link, the reviewer.
    const bar = client.getByRole("banner");
    await expect(bar.getByRole("img", { name: "Breakthirty" })).toBeVisible();
    await expect(bar).toContainText("OBU Health");
    const posts = bar.getByRole("navigation", { name: "Posts" });
    await expect(posts).toContainText(isWide(client) ? "Post 1 of 3" : "Post 1 of 3 · 0 approved");
    if (isWide(client)) {
      await expect(posts).toContainText("OBU · Week 4 · 14 Dec to 18 Dec");
      await expect(bar).toContainText(/Private link · until \d+ Jan/);
      await expect(bar).toContainText("Dana Reyes");
    }
    await expect(posts.getByRole("button", { name: "Previous post" })).toBeDisabled();

    const first = postArea(client);
    await expect(
      first.getByRole("heading", { level: 1, name: "Hunger was never the problem" }),
    ).toBeVisible();
    await expect(first).toContainText("Mon 14 Dec · 12 pm ET · Instagram: Post");
    await noSidewaysScroll(client);
    if (isPhone(client)) await tapTargetsOk(client);

    if (isWide(client)) {
      // 23c / 23d: three phones side by side with their labels, whole on screen, no page scroll.
      for (const [title, sub] of [
        ["In the feed", "Caption stops at “more”"],
        ["On the profile", "With the posts already up"],
        ["Opened", "Full caption and comments"],
      ]) {
        await expect(first.getByText(title, { exact: true })).toBeVisible();
        await expect(first.getByText(sub, { exact: true })).toBeVisible();
      }
      const phones = first.getByRole("figure");
      await expect(phones).toHaveCount(3);
      const viewport = client.viewportSize()!;
      for (const phone of await phones.all()) {
        const box = (await phone.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
        expect(box.width / box.height).toBeCloseTo(30 / 65, 1);
      }
      expect(
        await client.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
      ).toBeLessThanOrEqual(0);
      await expect(first.getByTestId("this-post")).toHaveCount(1);
      // The decision sits beside the title.
      await expect(first.getByRole("button", { name: "Approve Instagram" })).toBeVisible();
      await expect(first.getByText("or approve all 2 platforms at once")).toBeVisible();
    }
    await expect(client).toHaveScreenshot("client-review.png");

    // Click a spot on the post: a pin, and (desktop) that phone opens big with the note beside it.
    const area = isWide(client) ? first.getByTestId("stage-feed") : first;
    const media = area.getByRole("button", { name: "Leave a note on the post" });
    const box = (await media.boundingBox())!;
    if (isPhone(client))
      await media.tap({ position: { x: box.width * 0.25, y: box.height * 0.5 } });
    else await media.click({ position: { x: box.width * 0.25, y: box.height * 0.5 } });
    let noteText;
    if (isWide(client)) {
      const big = client.getByRole("dialog", { name: "Instagram, In the feed" });
      await expect(big).toBeVisible();
      await expect(big.getByRole("radio", { name: "In the feed" })).toBeChecked();
      await expect(big.getByTestId("draft-pin")).toBeVisible();
      const pop = big.getByRole("form", { name: "New note" });
      await expect(pop).toContainText("1New note here");
      noteText = pop.getByLabel("New note", { exact: true });
      await expect(noteText).toBeFocused();
      await noteText.fill("Can the headline be bigger here?");
      await expect(client).toHaveScreenshot("client-gallery.png");
      await pop.getByRole("button", { name: "Add note" }).click();
    } else {
      // 23k: the note sheet, right there.
      const sheet = client.getByRole("dialog", { name: "Note 1 on Instagram" });
      await expect(sheet).toBeVisible();
      await sheet
        .getByRole("textbox", { name: "Your note" })
        .fill("Can the headline be bigger here?");
      await sheet.getByRole("button", { name: "Add note" }).click();
    }

    // The name is asked once, filled in with the reviewer's name the team set.
    const dialog = client.getByRole("dialog", { name: "What’s your name?" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Your name")).toHaveValue("Dana Reyes");
    await dialog.getByLabel("Your name").fill("Dana");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog).toBeHidden();

    await expect.poll(() => db.calls.filter((c) => c.action === "comment").length).toBe(1);
    const call = db.calls.find((c) => c.action === "comment")!;
    expect(call).toMatchObject({
      name: "Dana",
      body: "Can the headline be bigger here?",
      slide: 0,
      view: "feed",
      platform: "instagram",
    });
    expect(Number(call.pin_x)).toBeCloseTo(25, 0);
    expect(Number(call.pin_y)).toBeCloseTo(50, 0);
    expect(call.website).toBe("");
    if (isWide(client)) {
      const big = client.getByRole("dialog", { name: "Instagram, In the feed" });
      await expect(big.getByTestId("comment")).toContainText("Can the headline be bigger here?");
      await expect(big.getByRole("button", { name: "Pin 1", exact: true })).toBeVisible();
      await client.keyboard.press("Escape");
      await expect(big).toBeHidden();
      await expect(notesOn(client, "Instagram").getByTestId("comment")).toHaveCount(1);
    }
    await expect(first.getByRole("button", { name: "Pin 1", exact: true }).first()).toBeVisible();

    // "or approve all 2 platforms at once" approves both, then the next post.
    await first.getByRole("button", { name: /approve all 2 platforms at once/i }).click();
    await expect(client.getByText("Every platform approved. On to the next one.")).toBeVisible();
    await expect(posts).toContainText("Post 2 of 3");
    await expect(first.getByRole("heading", { level: 1, name: "Small steps" })).toBeVisible();
    if (isWide(client))
      await expect(
        client.getByRole("navigation", { name: "Posts" }).last().locator("[aria-current]"),
      ).toHaveAttribute("aria-label", /Small steps/);
    expect(versionsOf(db.posts[0]).map((v) => [v.platform, v.status, v.decided_by_name])).toEqual([
      ["instagram", "approved", "Dana"],
      ["facebook", "approved", "Dana"],
    ]);

    // Ask for changes on the next one's Instagram: say what should change, then on to its Facebook.
    await first.getByRole("button", { name: "Ask for changes" }).first().click();
    const askBox = client.getByRole("textbox", { name: "What should change on Instagram?" });
    await expect(askBox).toBeFocused();
    await askBox.fill("Swap the photo for a warmer one");
    await (
      isWide(client)
        ? notesOn(client, "Instagram")
        : client.getByRole("dialog", { name: "Ask for changes" })
    )
      .getByRole("button", { name: "Ask for changes" })
      .click();
    await expect(client.getByText("Changes asked on Instagram. On to Facebook.")).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(first.getByRole("radio", { name: "Facebook, to review" })).toBeChecked();
    await expect(first.getByRole("radio", { name: "Instagram, changes asked" })).toBeVisible();
    expect(versionsOf(db.posts[1]).map((v) => [v.platform, v.status])).toEqual([
      ["instagram", "changes"],
      ["facebook", "to_review"],
    ]);
    expect(db.comments.at(-1)).toMatchObject({
      body: "Swap the photo for a warmer one",
      platform: "instagram",
    });

    // Team: the link's cards show the client's answers and what's new. They opened it before giving a name.
    await page.reload();
    await page.locator("h1").first().waitFor();
    await expect(page.getByText(/The client opened it just now/)).toBeVisible();
    const card = (title: string) => page.getByRole("article").filter({ hasText: title });
    await expect(card("Hunger was never the problem").getByTestId("card-status")).toHaveText(
      "Approved",
    );
    await expect(card("Hunger was never the problem")).toContainText("1 new note");
    await expect(card("Small steps").getByTestId("card-status")).toHaveText("Changes asked");
    await expect(card("Small steps")).toContainText("Dana: “Swap the photo for a warmer one”");
    await expect(card("Walk it off").getByTestId("card-status")).toHaveText("To review");

    // Opening it shows the pinned note, marks it seen; the team replies and resolves it.
    await page.getByRole("link", { name: "Hunger was never the problem" }).click();
    const feedback = await openNotes(page);
    await expect(feedback.getByTestId("client-status")).toHaveText("Approved");
    const decisions = feedback.getByTestId("version-decision");
    await expect(decisions).toHaveCount(2);
    await expect(decisions.nth(0)).toContainText(/Instagram\s*Approved by Dana/);
    await expect(decisions.nth(1)).toContainText(/Facebook\s*Approved by Dana/);
    await expect(
      page
        .getByRole("region", { name: "Preview" })
        .getByRole("button", { name: "Pin 1", exact: true }),
    ).toBeVisible();
    await expect(feedback.getByRole("button", { name: "Show pin 1" })).toBeVisible();
    await expect(feedback.getByTestId("comment")).toContainText("Can the headline be bigger here?");
    // Polish round: one line until opened.
    await feedback.getByTestId("note-toggle").click();
    await expect(feedback.getByTestId("comment")).toContainText("Pin · slide 1 · Feed");
    await expect.poll(() => db.reads.map((r) => r.post_id)).toContain("p-1");

    // The link has a reviewer now (Round E's prefilled name), so the box is addressed to them.
    await feedback.getByLabel("Reply to Dana Reyes").fill("Yes, we'll make it bigger.");
    await feedback.getByRole("button", { name: "Send note" }).click();
    await expect(feedback.getByTestId("comment")).toHaveCount(2);
    expect(db.comments.at(-1)).toMatchObject({ author_kind: "team", post_id: "p-1" });
    await feedback
      .getByTestId("comment")
      .filter({ hasText: "Can the headline be bigger here?" })
      .getByRole("button", { name: "Resolve" })
      .click();
    await expect(feedback.getByRole("button", { name: "Resolved (1)" })).toBeVisible();
    await feedback.scrollIntoViewIfNeeded();
    await expect(page).toHaveScreenshot("team-feedback.png");

    // Client again: the reply is there, the resolved note is tucked away and its pin is gone.
    await client.reload();
    await client.locator("h1").first().waitFor();
    await posts.getByRole("button", { name: "Previous post" }).click();
    await expect(
      first.getByRole("heading", { level: 1, name: "Hunger was never the problem" }),
    ).toBeVisible();
    const notes = isWide(client) ? notesOn(client, "Instagram") : client;
    if (!isWide(client)) await first.getByRole("button", { name: /notes? on Instagram/ }).click();
    await expect(notes.getByTestId("comment")).toContainText("Yes, we'll make it bigger.");
    await expect(notes.getByRole("button", { name: "Resolved (1)" })).toBeVisible();
    await expect(notes.getByRole("list", { name: "Resolved comments" })).toBeHidden();
    await expect(first.getByRole("button", { name: "Pin 1", exact: true })).toHaveCount(0);
    await notes.getByRole("button", { name: "Resolved (1)" }).click();
    await expect(notes.getByRole("list", { name: "Resolved comments" })).toContainText(
      "Can the headline be bigger here?",
    );
    await client.context().close();
  });

  // Round B2: a decision is for the version the client saw. A team save in between → "have another look".
  test("the team changes Facebook while the client looks: deciding asks for another look", async ({
    browser,
  }, info) => {
    const db = freshDb();
    const client = await clientPage(browser, info, db);
    await openAsClient(client);
    const first = postArea(client);
    await first.getByRole("radio", { name: "Facebook, to review" }).click();
    await expect(first.getByRole("button", { name: "Approve Facebook" })).toBeVisible();
    if (isWide(client))
      await expect(first.getByRole("heading", { name: /Notes · Facebook/ })).toBeVisible();

    // The team saves a new Facebook caption (the database moves its updated_at).
    const facebook = versionsOf(db.posts[0]).find((v) => v.platform === "facebook")!;
    Object.assign(facebook, {
      caption: "A new Facebook caption",
      updated_at: new Date().toISOString(),
    });

    await first.getByRole("button", { name: "Approve Facebook" }).click();
    const dialog = client.getByRole("dialog", { name: "What’s your name?" });
    if (await dialog.isVisible()) {
      await dialog.getByLabel("Your name").fill("Dana");
      await dialog.getByRole("button", { name: "Continue" }).click();
    }
    await expect(
      client.getByText("This post just changed. Have another look before you decide."),
    ).toBeVisible();
    expect(facebook.status).toBe("to_review");
    // The page has the new version now: deciding again goes through.
    await expect(first.getByText("A new Facebook caption").first()).toBeVisible();
    await first.getByRole("button", { name: "Approve Facebook" }).click();
    await expect(client.getByText("Facebook approved. On to Instagram.")).toBeVisible();
    expect(facebook).toMatchObject({ status: "approved", decided_by_name: "Dana" });
    expect(versionsOf(db.posts[0]).find((v) => v.platform === "instagram")!.status).toBe(
      "to_review",
    );
    await client.context().close();
  });

  // Round B2 (Figma 23e) + overnight 1.1: a profile setup item holds the whole profile (banner, picture, bio), shown
  // together on the platform's page and approved as one.
  test("a LinkedIn profile: every part on the page, then Approve the profile", async ({
    browser,
  }, info) => {
    const db = freshDb();
    db.posts.push({
      id: "p-4",
      client_id: CLIENT,
      review_link_id: "link-4",
      title: null,
      caption: "Physician-led weight care, online.",
      media: [
        { path: `${CLIENT}/p-4/blue.png`, type: "image", width: 1128, height: 191, part: "banner" },
        { path: `${CLIENT}/p-4/red.png`, type: "image", width: 400, height: 400, part: "avatar" },
      ],
      goes_live_at: null,
      status: "in_review",
      sent_at: SENT_AT,
      kind: "profile",
      created_at: "2026-12-09T12:00:00Z",
      updated_at: "2026-12-09T12:00:00Z",
      versions: [
        {
          platform: "linkedin",
          format: "profile",
          caption: null,
          media: null,
          poll: null,
          thread: [],
          link: null,
          status: "to_review",
          decided_by_name: null,
          decided_at: null,
          changed_after_approval: false,
          position: 3,
          updated_at: "2026-12-09T12:00:00Z",
        },
      ],
    });
    const client = await clientPage(browser, info, db);
    await openAsClient(client);
    const bar = client.getByRole("banner").getByRole("navigation", { name: "Posts" });
    for (let i = 0; i < 3; i++) await bar.getByRole("button", { name: "Next post" }).click();
    await expect(bar).toContainText("Post 4 of 4");
    const item = postArea(client);
    await expect(item.getByText("Profile setup · LinkedIn").first()).toBeVisible();
    await expect(item.getByTestId("new-part")).toHaveCount(3);
    await expect(item.getByText("Physician-led weight care, online.")).toBeVisible();
    // One platform: no tabs, no "approve all".
    await expect(item.getByRole("radio", { name: /LinkedIn,/ })).toHaveCount(0);
    await expect(item.getByRole("button", { name: /approve all/ })).toHaveCount(0);
    await expect(item.getByRole("button", { name: "Approve the profile" })).toBeVisible();
    if (isWide(client)) {
      await expect(item.getByRole("radio", { name: "Desktop" })).toBeChecked();
      await expect(client).toHaveScreenshot("client-profile.png");
      await item.getByRole("radio", { name: "Phone" }).click();
      await expect(item.getByRole("figure", { name: "LinkedIn page, on a phone" })).toBeVisible();
    } else {
      await expect(item.getByRole("radio", { name: "Phone" })).toBeChecked();
      await item.scrollIntoViewIfNeeded();
      await noSidewaysScroll(client);
      if (isPhone(client)) await tapTargetsOk(client);
      await expect(item).toHaveScreenshot("client-profile.png");
    }

    await item.getByRole("button", { name: "Approve the profile" }).click();
    const dialog = client.getByRole("dialog", { name: "What’s your name?" });
    await dialog.getByLabel("Your name").fill("Dana");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(client.getByText("Approved. On to the next one.")).toBeVisible();
    await expect(bar).toContainText("Post 1 of 4");
    expect(versionsOf(db.posts[3])[0]).toMatchObject({
      status: "approved",
      decided_by_name: "Dana",
    });
    expect(db.calls.find((c) => c.action === "decide")).toMatchObject({
      platform: "linkedin",
      decision: "approved",
    });
    await client.context().close();
  });

  test("a revoked, expired or unknown link has ended", async ({ browser }, info) => {
    const db = freshDb();
    db.links.push(
      link({ id: "link-r", share_token: "R".repeat(43), revoked_at: "2026-12-10T10:00:00Z" }),
      link({ id: "link-e", share_token: "E".repeat(43), expires_at: "2026-12-01T04:59:00Z" }),
    );
    const client = await clientPage(browser, info, db);
    // The addresses themselves are pinned by the unit test (page-rules.test.ts).
    const both = NEW_LINK_CONTACTS.join(",");
    for (const [token, subject] of [
      ["R".repeat(43), "New%20review%20link%20please%3A%20OBU%20%C2%B7%20Week%204"],
      ["E".repeat(43), "New%20review%20link%20please%3A%20OBU%20%C2%B7%20Week%204"],
      ["U".repeat(43), "New%20review%20link%20please"],
    ]) {
      await openAsClient(client, token);
      await expect(client.getByRole("heading", { name: "This link has ended" })).toBeVisible();
      await expect(client.getByRole("button", { name: /Approve/ })).toHaveCount(0);
      // 23i: one email to both of us, the link's name in the subject when we know it.
      await expect(
        client.getByRole("link", { name: "Ask Breakthirty for a new link" }),
      ).toHaveAttribute("href", `mailto:${both}?subject=${subject}`);
      for (const email of NEW_LINK_CONTACTS) await expect(client.getByText(email)).toBeVisible();
      // Both logos when the link was real; Breakthirty's alone for a made-up one.
      if (token !== "U".repeat(43))
        await expect(client.getByRole("banner")).toContainText("OBU Health");
    }
    await expect(client.getByRole("banner").getByText("OBU Health")).toHaveCount(0);
    await openAsClient(client, "R".repeat(43));
    await noSidewaysScroll(client);
    await expect(client).toHaveScreenshot("client-ended.png");
    await client.context().close();
  });

  test("a working link with nothing in review yet says so, with Blip", async ({
    browser,
  }, info) => {
    const db = freshDb();
    // One draft on the link: drafts never reach the client.
    db.posts = [
      post("p-9", "Still a draft", "2026-12-20T17:00:00.000Z", "blue", { status: "draft" }),
    ];
    const client = await clientPage(browser, info, db);
    await openAsClient(client);
    await expect(client.getByRole("heading", { name: "Nothing to review yet" })).toBeVisible();
    await expect(client.getByText("We’ll add posts here soon.")).toBeVisible();
    await expect(
      client.locator("main").getByText("OBU · Week 4", { exact: true }).last(),
    ).toBeVisible();
    await expect(client.getByRole("img", { name: "Breakthirty" })).toBeVisible();
    // No intro for an empty link.
    await expect(client.getByRole("dialog", { name: /is ready for you/ })).toHaveCount(0);
    await expect(client.getByText("Still a draft")).toHaveCount(0);
    await expect(client.getByRole("button", { name: /Approve/ })).toHaveCount(0);
    await expect(client.getByText(/approved/)).toHaveCount(0);
    await noSidewaysScroll(client);
    await expect(client).toHaveScreenshot("client-empty.png");
    await client.context().close();
  });

  // Round E (23h): after the last decision, a thank-you with every post's answer; back to the posts from there.
  test("the last decision shows all done, with each post's answer", async ({ browser }, info) => {
    const db = freshDb();
    db.links = [link({ reviewer_name: "Dana" })];
    const decided = { decided_by_name: "Dana", decided_at: "2026-12-12T10:00:00Z" };
    for (const v of versionsOf(db.posts[0])) Object.assign(v, { status: "approved", ...decided });
    Object.assign(versionsOf(db.posts[1])[0], { status: "changes", ...decided });
    Object.assign(versionsOf(db.posts[1])[1], { status: "approved", ...decided });
    db.comments = [
      note("n-1", "p-2", 2, "Warmer photo, please", { ...DOUG, platform: "instagram" }),
    ];
    const client = await clientPage(browser, info, db);
    await openAsClient(client);
    const bar = client.getByRole("banner").getByRole("navigation", { name: "Posts" });
    // It opens on the one still to review.
    await expect(bar).toContainText("Post 3 of 3");
    await expect(postArea(client).getByRole("heading", { level: 1 })).toHaveText("Walk it off");
    await postArea(client)
      .getByRole("button", { name: /approve all 2 platforms at once/i })
      .click();
    const name = client.getByRole("dialog", { name: "What’s your name?" });
    await name.getByRole("button", { name: "Continue" }).click();
    await expect(client.getByText("Every platform approved. That’s every post.")).toBeVisible();

    await expect(
      client.getByRole("heading", { name: "That’s everything, thank you!" }),
    ).toBeVisible();
    await expect(bar).toContainText("All 3 reviewed");
    await expect(
      client.getByText(
        "We’ve got your answers. We’ll fix the one you asked about and send it back to you.",
      ),
    ).toBeVisible();
    const lines = client.locator("main").getByRole("listitem");
    await expect(lines).toHaveText([
      /Hunger was never the problem\s*All 2 platforms approved/,
      /Small steps\s*Changes asked on Instagram · 1 note/,
      /Walk it off\s*All 2 platforms approved/,
    ]);
    await expect(
      client.getByText(/You can come back to this link any time until \d+ Jan/),
    ).toBeVisible();
    await noSidewaysScroll(client);
    await expect(client).toHaveScreenshot("client-done.png");

    // Coming back to a finished link shows the thank-you first; "Look through them again" goes to post 1.
    await client.reload();
    await expect(
      client.getByRole("heading", { name: "That’s everything, thank you!" }),
    ).toBeVisible();
    await client.getByRole("button", { name: "Look through them again" }).click();
    await expect(bar).toContainText(isWide(client) ? "Post 1 of 3" : "Post 1 of 3 · 2 approved");
    await expect(postArea(client).getByRole("heading", { level: 1 })).toHaveText(
      "Hunger was never the problem",
    );
    await client.context().close();
  });

  test("the team revokes a link, then makes a new one", async ({ page }) => {
    const db = freshDb();
    await stubTeam(page, db);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await ready(page, "/review/link-4");

    // "Preview as client" opens the client's page marked as a preview (it doesn't count as the client opening it).
    await expect(page.getByRole("link", { name: "Preview as client" })).toHaveAttribute(
      "href",
      new RegExp(`/r/${TOKEN}\\?preview=1$`),
    );
    await page.getByRole("button", { name: "Link settings" }).click();
    const menu = page.getByRole("dialog", { name: "Link settings" });
    await expect(menu.getByRole("status")).toContainText("Open · valid until");
    // The menu stays on screen at every size (it opens under the settings button).
    const box = (await menu.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    // 17 Dec: in the top layer, so nothing on the page (a table, the Blip button) is drawn over it.
    expect(await menu.evaluate((el) => el.matches(":popover-open"))).toBe(true);
    const corner = { x: box.x + box.width - 4, y: box.y + box.height - 4 };
    expect(
      await menu.evaluate((el, at) => el.contains(document.elementFromPoint(at.x, at.y)), corner),
    ).toBe(true);
    await noSidewaysScroll(page);
    if (isPhone(page)) await tapTargetsOk(page);
    await expect(page).toHaveScreenshot("link-menu.png");

    await menu.getByRole("button", { name: "Revoke" }).click();
    await page
      .getByRole("dialog", { name: "Revoke this link?" })
      .getByRole("button", { name: "Revoke" })
      .click();
    await expect.poll(() => db.links[0].revoked_at).not.toBeNull();

    // An ended link can't be copied or previewed; the pill says so.
    await expect(page.getByRole("button", { name: "Copy link", exact: true })).toBeDisabled();
    await expect(page.getByText("Ended", { exact: true }).first()).toBeVisible();

    if (!(await menu.isVisible()))
      await page.getByRole("button", { name: "Link settings" }).click();
    await expect(menu.getByRole("status")).toContainText("Revoked");
    await menu.getByRole("button", { name: "New link" }).click();
    await page
      .getByRole("dialog", { name: "Make a new link?" })
      .getByRole("button", { name: "Make new link" })
      .click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toMatch(/\/r\/N{43}$/);
    expect(db.links[0]).toMatchObject({ share_token: "N".repeat(43), revoked_at: null });
  });
});

// ───────────────────────────────────────────── Round C (15 Dec 2026): rounds, box notes, Send to client

/** signInAs's user: "you" in "Ryan and you". */
const ME = "00000000-0000-4000-8000-000000000001";
const note = (
  id: string,
  postId: string,
  round: number | null,
  body: string,
  over: Row = {},
): Row => ({
  id,
  post_id: postId,
  author_name: "Ryan Reyes",
  author_kind: "team",
  body,
  slide: 0,
  pin_x: null,
  pin_y: null,
  box_w: null,
  box_h: null,
  view: "post",
  platform: null,
  round_id: round === null ? null : `link-4:r${round}`,
  parent_id: null,
  hidden_from_client: false,
  resolved_at: null,
  created_by: "u-ryan",
  created_at: "2026-12-10T10:00:00Z",
  ...over,
});
const DOUG = { author_name: "Doug", author_kind: "client", created_by: null };

/** The client's `load` answer, as the page got it (what reaches the browser, not just what's drawn). */
async function loadAnswer(client: Page, open: () => Promise<unknown>) {
  const res = client.waitForResponse(
    (r) =>
      r.url().includes("/functions/v1/review-public") &&
      (r.request().postDataJSON() as Row).action === "load",
  );
  await open();
  return (await (await res).json()) as { posts: { id: string; comments: Row[] }[] };
}
const card = (page: Page, title: string) => page.getByRole("article").filter({ hasText: title });

test.describe("Review rounds (round C)", () => {
  test("Round 1 is the team's: Ready cards, Send to client, then the client sees Round 2", async ({
    page,
    browser,
  }, info) => {
    const db = freshDb();
    db.links = [link({ round: 1, reviewer_name: "Doug" })];
    for (const p of db.posts) p.sent_at = null;
    db.posts[2].status = "draft";
    db.comments = [
      note("n-1", "p-1", 1, "Is the headline too long?", {
        pin_x: 20,
        pin_y: 30,
        box_w: 40,
        box_h: 20,
      }),
      note("n-2", "p-2", 1, "Swap the photo", {
        resolved_at: "2026-12-10T11:00:00Z",
        created_by: ME,
        author_name: "Fatima Noor",
      }),
    ];
    await stubTeam(page, db);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);

    // The client, before the send: nothing to review, and nothing of the team's in the answer.
    const client = await clientPage(browser, info, db);
    const before = await loadAnswer(client, () => openAsClient(client));
    expect(before.posts).toEqual([]);
    await expect(client.getByRole("heading", { name: "Nothing to review yet" })).toBeVisible();

    // 24b / 24d: Round 1 · Internal, "Not sent to Doug yet", Ready or open notes on each card, no Copy link.
    await ready(page, "/review/link-4");
    await expect(page.getByTestId("round-pill")).toHaveText("Internal review");
    await expect(page.getByTestId("not-sent")).toHaveText("Not sent to Doug yet");
    await expect(page.getByRole("button", { name: "Copy link", exact: true })).toHaveCount(0);
    await expect(card(page, "Hunger was never the problem").getByTestId("card-status")).toHaveText(
      "1 open note",
    );
    await expect(card(page, "Small steps").getByTestId("card-status")).toHaveText("Ready");
    await expect(card(page, "Walk it off").getByTestId("card-status")).toHaveText("Draft");
    await noSidewaysScroll(page);
    if (isPhone(page)) await tapTargetsOk(page);
    await expect(page).toHaveScreenshot("round-internal.png");

    // 24d: what Doug will see, what stays hidden, the warning (it doesn't block), the message.
    await page.getByRole("button", { name: "Send to client" }).click();
    const dialog = page.getByRole("dialog", { name: "Send OBU · Week 4 to Doug?" });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("list", { name: "What’s sent" }).getByRole("listitem"),
    ).toHaveText([
      "2 posts, each with its platform versions",
      "2 internal notes from Ryan and you will be hidden",
      /^Link stays open until \d+ Jan$/,
      // (the "!" before it is an icon)
      /1 post still has an unresolved internal note: “Hunger was never the problem”$/,
      "1 draft stays with the team",
    ]);
    const message =
      "Hi Doug, here’s OBU · Week 4. Approve each post or leave a note right on it. Takes about 5 minutes.";
    await expect(dialog.getByLabel("Message with the link (optional)")).toHaveValue(message);
    if (isPhone(page)) await tapTargetsOk(page);
    await expect(page).toHaveScreenshot("send-dialog.png");
    await dialog.getByRole("button", { name: "Copy link and message" }).click();
    await expect(page.getByText("Sent to Doug. Link and message copied.")).toBeVisible();
    expect(db.sends).toEqual([{ p_link: "link-4", p_message: message }]);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
      new RegExp(`^${message.replace(/[.?]/g, "\\$&")}\\n\\nhttp.*/r/${TOKEN}$`),
    );
    await expect(page.getByTestId("round-pill")).toHaveText("With Doug");
    await expect(page.getByRole("button", { name: "Copy link", exact: true })).toBeVisible();
    await expect(page.getByTestId("not-sent")).toHaveCount(0);
    await expect(card(page, "Small steps").getByTestId("card-status")).toHaveText("To review");

    // The client: the two posts, and none of the internal notes, in the page or in the answer.
    const after = await loadAnswer(client, () => client.reload());
    expect(after.posts.map((p) => p.id)).toEqual(["p-1", "p-2"]);
    expect(after.posts.flatMap((p) => p.comments)).toEqual([]);
    expect(JSON.stringify(after)).not.toContain("headline too long");
    await client.locator("h1").first().waitFor();
    // Round E: posts now, so the intro first; then one post at a time, the second a "Next post" away.
    await client.getByRole("button", { name: "Start with post 1" }).click();
    await client
      .getByRole("banner")
      .getByRole("navigation", { name: "Posts" })
      .getByRole("button", { name: "Next post" })
      .click();
    await expect(client.locator("main").getByRole("heading", { level: 1 })).toHaveText(
      "Small steps",
    );
    await expect(client.getByText("Is the headline too long?")).toHaveCount(0);
    await expect(client.getByText("Walk it off")).toHaveCount(0);
    await client.context().close();
  });

  test("the client sees this round's notes and earlier client rounds read-only; never internal or hidden ones", async ({
    page,
    browser,
  }, info) => {
    const db = freshDb();
    db.links = [link({ round: 3, reviewer_name: "Doug" })];
    db.comments = [
      note("n-1", "p-1", 1, "Internal: check the claim", {
        resolved_at: "2026-12-10T11:00:00Z",
        created_at: "2026-12-10T09:00:00Z",
      }),
      note("n-2", "p-1", 2, "Could the logo be smaller?", {
        ...DOUG,
        pin_x: 10,
        pin_y: 10,
        platform: "instagram",
        resolved_at: "2026-12-11T09:00:00Z",
        created_at: "2026-12-10T12:00:00Z",
      }),
      note("n-3", "p-1", 2, "Done, it’s smaller now.", {
        parent_id: "n-2",
        platform: "instagram",
        author_name: "Fatima Noor",
        created_by: ME,
        created_at: "2026-12-10T13:00:00Z",
      }),
      note("n-4", "p-1", 3, "Remove this line, the logo already says it.", {
        ...DOUG,
        pin_x: 20,
        pin_y: 20,
        box_w: 40,
        box_h: 15,
        platform: "instagram",
        created_at: "2026-12-14T09:00:00Z",
      }),
      note("n-5", "p-1", 3, "Team only: wait for legal", {
        platform: "instagram",
        hidden_from_client: true,
        created_at: "2026-12-14T10:00:00Z",
      }),
    ];
    await stubTeam(page, db);

    // The answer itself: rounds 2 and 3 only, no hidden note, no flags or round ids.
    const client = await clientPage(browser, info, db);
    const answer = await loadAnswer(client, () => openAsClient(client));
    const sent = answer.posts.find((p) => p.id === "p-1")!.comments;
    expect(sent.map((c) => [c.id, c.round, c.current])).toEqual([
      ["n-2", 2, false],
      ["n-3", 2, false],
      ["n-4", 3, true],
    ]);
    expect(sent.some((c) => "hidden_from_client" in c || "round_id" in c)).toBe(false);

    const area = postArea(client);
    // Round E: the notes are on the right (desktop) or in a sheet ("1 note on Instagram", phones and tablets).
    const notes = isWide(client)
      ? notesOn(client, "Instagram")
      : client.getByRole("dialog", { name: "Notes · Instagram" });
    const showNotes = async () => {
      if (!isWide(client)) await area.getByRole("button", { name: /notes? on Instagram/ }).click();
    };
    // The box shows on the phones it can be on (feed and opened; never the profile).
    await expect(area.getByRole("button", { name: "Box 1", exact: true }).first()).toBeVisible();
    await expect(area.getByTestId("note-box").first()).toBeVisible();
    await showNotes();
    await expect(notes.getByTestId("comment")).toHaveCount(1);
    await expect(notes.getByTestId("comment")).toContainText("Remove this line");
    await expect(client.getByText("wait for legal")).toHaveCount(0);
    await expect(client.getByText("check the claim")).toHaveCount(0);
    await notes.getByRole("button", { name: "Earlier rounds (1)" }).click();
    const earlier = notes.getByRole("region", { name: "First look" });
    await expect(earlier).toContainText("Could the logo be smaller?");
    await expect(earlier.getByTestId("reply")).toContainText("Done, it’s smaller now.");
    await expect(earlier.getByRole("button", { name: /Resolve|Reopen/ })).toHaveCount(0);
    await noSidewaysScroll(client);
    await expect(client).toHaveScreenshot("client-rounds.png");

    // 24c: the team's rail. Round 3 first; earlier rounds collapsed with what's in them.
    await ready(page, "/review/link-4/p-1");
    const rail = await openNotes(page);
    await expect(page.getByTestId("round-pill")).toHaveText("With Doug · 2nd look");
    await expect(rail.getByTestId("open-notes")).toHaveText("2 open");
    await expect(rail.getByTestId("note-group").first()).toContainText(/with doug · 2nd look/i);
    await expect(rail.getByRole("button", { name: /^With Doug(?! · 2nd)/ })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expect(
      rail.getByRole("button", {
        name: /internal review\s*Ryan · 1 resolved · hidden from client/i,
      }),
    ).toBeVisible();
    const n4 = rail.getByTestId("comment").filter({ hasText: "Remove this line" });
    // Polish round: one line until opened.
    await expect(n4.getByTestId("note-line")).toContainText("Remove this line");
    await expect(n4).not.toContainText("Box · slide 1");
    await n4.getByTestId("note-toggle").click();
    await expect(n4).toContainText("Box · slide 1");
    await expect(rail.getByTestId("comment").filter({ hasText: "wait for legal" })).toContainText(
      "Hidden from Doug",
    );

    // Reply to Doug's note: it joins Round 3, on Instagram, and the client sees it.
    await n4.getByRole("button", { name: "Reply", exact: true }).click();
    await n4.getByLabel("Reply to Doug").fill("We’ll take it out.");
    await n4.getByRole("button", { name: "Reply", exact: true }).last().click();
    await expect(n4.getByTestId("reply")).toContainText("We’ll take it out.");
    expect(db.comments.at(-1)).toMatchObject({
      parent_id: "n-4",
      round_id: "link-4:r3",
      platform: "instagram",
    });
    await rail.scrollIntoViewIfNeeded();
    await noSidewaysScroll(page);
    if (isPhone(page)) await tapTargetsOk(page);
    await expect(page).toHaveScreenshot("notes-rail.png");
    await client.reload();
    await client.locator("h1").first().waitFor();
    await showNotes();
    await expect(notes.getByTestId("reply")).toContainText("We’ll take it out.");

    // Hide it from Doug: the note and its reply are gone for him.
    await n4.getByRole("button", { name: "Hide from Doug" }).click();
    await expect.poll(() => db.comments.find((c) => c.id === "n-4")!.hidden_from_client).toBe(true);
    await expect(n4).toContainText("Hidden from Doug");
    const hidden = await loadAnswer(client, () => client.reload());
    expect(hidden.posts.find((p) => p.id === "p-1")!.comments.map((c) => c.id)).toEqual([
      "n-2",
      "n-3",
    ]);
    await client.locator("h1").first().waitFor();
    await expect(client.getByText("Remove this line")).toHaveCount(0);
    await expect(client.getByText("We’ll take it out.")).toHaveCount(0);
    await showNotes();
    await expect(notes.getByText("No comments in this round yet.")).toBeVisible();
    await client.context().close();
  });

  test("a post added while the client has the link waits for Send update", async ({
    page,
    browser,
  }, info) => {
    const db = freshDb();
    db.links = [link({ reviewer_name: "Doug" })];
    db.posts[2].sent_at = null;
    await stubTeam(page, db);

    const client = await clientPage(browser, info, db);
    const before = await loadAnswer(client, () => openAsClient(client));
    expect(before.posts.map((p) => p.id)).toEqual(["p-1", "p-2"]);

    await ready(page, "/review/link-4");
    await expect(card(page, "Walk it off").getByTestId("card-status")).toHaveText("Not sent yet");
    const banner = page.getByTestId("send-update");
    await expect(banner).toContainText("1 post isn’t sent to Doug yet.");
    await expect(page.getByText("0 of 2 approved")).toBeVisible();
    await noSidewaysScroll(page);
    if (isPhone(page)) await tapTargetsOk(page);
    await expect(page).toHaveScreenshot("send-update.png");

    await banner.getByRole("button", { name: "Send update" }).click();
    await expect(page.getByText("Sent 1 post to Doug")).toBeVisible();
    expect(db.sends).toEqual([{ p_link: "link-4" }]);
    await expect(banner).toHaveCount(0);
    await expect(card(page, "Walk it off").getByTestId("card-status")).toHaveText("To review");
    await expect(page.getByTestId("round-pill")).toHaveText("With Doug");

    const after = await loadAnswer(client, () => client.reload());
    expect(after.posts.map((p) => p.id)).toEqual(["p-1", "p-2", "p-3"]);
    await client.context().close();
  });

  test("Send again starts the next client round", async ({ page }) => {
    const db = freshDb();
    db.links = [link({ reviewer_name: "Doug" })];
    await stubTeam(page, db);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await ready(page, "/review/link-4");
    await page.getByRole("button", { name: "Link settings" }).click();
    await page.getByRole("button", { name: "Send again for a 2nd look" }).click();
    const dialog = page.getByRole("dialog", { name: "Send OBU · Week 4 to Doug again?" });
    await expect(dialog).toContainText("This starts Doug’s 2nd look");
    await expect(dialog).toContainText("with the notes from earlier looks");
    await dialog.getByRole("button", { name: "Just copy the link" }).click();
    await expect(page.getByText("Sent to Doug for a 2nd look. Link copied.")).toBeVisible();
    expect(db.sends).toEqual([{ p_link: "link-4", p_message: "" }]);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
      new RegExp(`^http.*/r/${TOKEN}$`),
    );
    await expect(page.getByTestId("round-pill")).toHaveText("With Doug · 2nd look");
  });

  test("notes on the media: drag a box (tap a pin on phones), or Enter and the arrow keys", async ({
    page,
    browser,
  }, info) => {
    const db = freshDb();
    db.links = [link({ reviewer_name: "Doug" })];
    await stubTeam(page, db);
    await ready(page, "/review/link-4/p-1");
    const rail = page.getByRole("region", { name: "Notes" });
    // Round D: the notes are on the phone (the Feed view here), the new note's box under it.
    const preview = page.getByRole("region", { name: "Preview" });
    const media = preview.getByRole("button", { name: "Leave a note on the post" });
    await expect(preview.getByTestId("notes-hint")).toBeVisible();
    await media.scrollIntoViewIfNeeded();
    const b = (await media.boundingBox())!;
    const phone = isPhone(page);
    if (phone) {
      await media.tap({ position: { x: b.width * 0.2, y: b.height * 0.2 } });
    } else {
      await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.2);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.4, { steps: 6 });
      await expect(preview.getByTestId("drawing-box")).toBeVisible();
      await page.mouse.up();
      await expect(preview.getByTestId("draft-box")).toBeVisible();
    }
    // 23f: the note, numbered; in a client round it can stay hidden from Doug.
    const pop = preview.getByRole("form", { name: /New note/ });
    await expect(pop).toContainText(phone ? "1New note here" : "1New note on this area");
    await expect(pop.getByLabel("New note", { exact: true })).toBeFocused();
    await pop.getByLabel("New note", { exact: true }).fill("Can the bowl be a bit brighter?");
    await noSidewaysScroll(page);
    await expect(page).toHaveScreenshot("box-note.png");
    await pop.getByLabel("Hide from Doug").check();
    await pop.getByRole("button", { name: "Add note" }).click();
    await expect.poll(() => db.comments.length).toBe(1);
    const saved = db.comments[0];
    expect(saved).toMatchObject({
      body: "Can the bowl be a bit brighter?",
      platform: "instagram",
      view: "feed",
      slide: 0,
      hidden_from_client: true,
      round_id: "link-4:r2",
    });
    expect(Number(saved.pin_x)).toBeCloseTo(20, 0);
    expect(Number(saved.pin_y)).toBeCloseTo(20, 0);
    if (phone) expect(saved.box_w).toBeNull();
    else {
      expect(Number(saved.box_w)).toBeCloseTo(30, 0);
      expect(Number(saved.box_h)).toBeCloseTo(20, 0);
    }
    await expect(pop).toHaveCount(0);
    await expect(
      preview.getByRole("button", { name: phone ? "Pin 1" : "Box 1", exact: true }),
    ).toBeVisible();
    // 17 Dec: drawing a note leaves the Notes drawer closed; tapping its pin opens it there, picked and in view.
    const drawer = page.getByTestId("notes-drawer");
    await expect(drawer).toHaveAttribute("data-open", "false");
    await preview.getByRole("button", { name: phone ? "Pin 1" : "Box 1", exact: true }).click();
    await expect(drawer).toHaveAttribute("data-open", "true");
    const picked = rail.getByTestId("comment");
    await expect(picked).toHaveAttribute("data-active", "true");
    await expect(picked).toBeInViewport();
    await expect(picked).toContainText(phone ? "Pin · slide 1 · Feed" : "Box · slide 1 · Feed");
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveAttribute("data-open", "false");

    // The same spot on another view: Opened shows the pin too, and saves "opened".
    await preview
      .getByRole("radiogroup", { name: "View" })
      .getByRole("radio", { name: "Opened" })
      .click();
    await expect(
      preview.getByRole("button", { name: phone ? "Pin 1" : "Box 1", exact: true }),
    ).toBeVisible();
    // Profile: no notes there.
    await preview
      .getByRole("radiogroup", { name: "View" })
      .getByRole("radio", { name: "Profile" })
      .click();
    await expect(preview.getByRole("button", { name: "Leave a note on the post" })).toHaveCount(0);
    await expect(preview.getByTestId("notes-hint")).toHaveText("Notes go on the other views.");

    // Keyboard: Enter drops a pin in the middle; back on the media, the arrows move it (2 % a press).
    if (!phone) {
      await preview
        .getByRole("radiogroup", { name: "View" })
        .getByRole("radio", { name: "Opened" })
        .click();
      await media.focus();
      await page.keyboard.press("Enter");
      await expect(pop).toContainText("2New note here");
      await media.focus();
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowUp");
      await pop.getByLabel("New note", { exact: true }).fill("A pin from the keyboard");
      await pop.getByRole("button", { name: "Add note" }).click();
      await expect.poll(() => db.comments.length).toBe(2);
      expect(db.comments[1]).toMatchObject({ pin_x: 54, pin_y: 48, box_w: null, view: "opened" });
    }

    // Round E: the client draws on the phones too (a pin on phones); saved with its platform, view and box.
    const client = await clientPage(browser, info, db);
    await openAsClient(client);
    const first = postArea(client);
    // The team's hidden note isn't there.
    await expect(client.getByText("Can the bowl be a bit brighter?")).toHaveCount(0);
    const drag = async (target: ReturnType<Page["getByRole"]>) => {
      const cb = (await target.boundingBox())!;
      await client.mouse.move(cb.x + cb.width * 0.6, cb.y + cb.height * 0.6);
      await client.mouse.down();
      await client.mouse.move(cb.x + cb.width * 0.9, cb.y + cb.height * 0.8, { steps: 6 });
      await client.mouse.up();
    };
    const ask = client.getByRole("dialog", { name: "What’s your name?" });
    let view = "feed";
    if (isWide(client)) {
      // 23f: open "Opened" big (its button, for keyboards); the arrow keys switch views.
      await first.getByRole("button", { name: "Open “Opened” big" }).focus();
      await client.keyboard.press("Enter");
      const big = client.getByRole("dialog", { name: /^Instagram, / });
      await expect(big.getByRole("radio", { name: "Opened" })).toBeChecked();
      await expect(big).toContainText("Esc to close · arrow keys switch views");
      await client.keyboard.press("ArrowLeft");
      await expect(big.getByRole("radio", { name: "On the profile" })).toBeChecked();
      await expect(big.getByRole("button", { name: "Leave a note on the post" })).toHaveCount(0);
      await client.keyboard.press("ArrowRight");
      await expect(big.getByRole("radio", { name: "Opened" })).toBeChecked();
      // The team's keyboard pin (shown to the client) is there.
      await expect(big.getByRole("button", { name: "Pin 1", exact: true })).toBeVisible();
      // Drag a box: the note opens beside it. Esc drops the box first, then closes.
      const target = big.getByRole("button", { name: "Leave a note on the post" });
      await drag(target);
      const pop = big.getByRole("form", { name: "New note" });
      await expect(pop).toContainText("2New note on this area");
      await client.keyboard.press("Escape");
      await expect(pop).toHaveCount(0);
      await expect(big).toBeVisible();
      await drag(target);
      await pop.getByLabel("New note", { exact: true }).fill("Brighter, please");
      await pop.getByRole("button", { name: "Add note" }).click();
      await ask.getByLabel("Your name").fill("Doug");
      await ask.getByRole("button", { name: "Continue" }).click();
      await expect(big.getByRole("button", { name: "Box 2", exact: true })).toBeVisible();
      await client.keyboard.press("Escape");
      await expect(big).toBeHidden();
      view = "opened";
    } else {
      // 23j / 23k: on the post itself; the note sheet opens right there.
      const cm = first.getByRole("button", { name: "Leave a note on the post" });
      await cm.scrollIntoViewIfNeeded();
      const cb = (await cm.boundingBox())!;
      if (phone) await cm.tap({ position: { x: cb.width * 0.6, y: cb.height * 0.6 } });
      else await drag(cm);
      const sheet = client.getByRole("dialog", { name: /^Note \d on Instagram/ });
      await sheet.getByRole("textbox", { name: "Your note" }).fill("Brighter, please");
      await sheet.getByRole("button", { name: "Add note" }).click();
      await ask.getByLabel("Your name").fill("Doug");
      await ask.getByRole("button", { name: "Continue" }).click();
    }
    await expect.poll(() => db.comments.length).toBe(phone ? 2 : 3);
    const fromClient = db.comments.at(-1)!;
    expect(fromClient).toMatchObject({
      body: "Brighter, please",
      platform: "instagram",
      view,
      round_id: "link-4:r2",
    });
    if (phone) expect(fromClient.box_w).toBeNull();
    else expect(Number(fromClient.box_w)).toBeCloseTo(30, 0);
    await client.context().close();
  });
});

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

// ───────────────────────────────────────────── Overnight 1.3 (15 Dec 2026): a real week, start to end

/** Real-size files made in the browser: phone photos (JPEG 3024 × 4032), a wide photo, a short video, a PDF. */
async function realFiles(page: Page) {
  const made = await page.evaluate(async () => {
    const jpeg = async (w: number, h: number, hue: number, label: string) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const g = c.getContext("2d")!;
      const grad = g.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, `hsl(${hue} 60% 55%)`);
      grad.addColorStop(1, `hsl(${(hue + 40) % 360} 55% 30%)`);
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
      g.fillStyle = "white";
      g.font = `bold ${Math.round(w / 8)}px sans-serif`;
      g.fillText(label, w / 10, h / 2);
      const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/jpeg", 0.92));
      return [...new Uint8Array(await blob.arrayBuffer())];
    };
    const video = async () => {
      const c = document.createElement("canvas");
      c.width = 540;
      c.height = 960;
      const g = c.getContext("2d")!;
      const rec = new MediaRecorder(c.captureStream(30), { mimeType: "video/webm" });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.start();
      for (let i = 0; i < 30; i++) {
        g.fillStyle = `hsl(${i * 8} 60% 50%)`;
        g.fillRect(0, 0, 540, 960);
        g.fillStyle = "white";
        g.font = "bold 80px sans-serif";
        g.fillText(`Clip ${i}`, 60, 480);
        await new Promise((r) => setTimeout(r, 33));
      }
      rec.stop();
      await new Promise((r) => (rec.onstop = r));
      return [...new Uint8Array(await new Blob(chunks).arrayBuffer())];
    };
    const photos = [];
    for (let i = 0; i < 6; i++) photos.push(await jpeg(3024, 4032, i * 50, `Slide ${i + 1}`));
    return {
      photos,
      single: await jpeg(4032, 3024, 200, "Walk"),
      video: await video(),
    };
  });
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  for (let i = 0; i < 8; i++)
    doc.addPage([1080, 1350]).drawText(`Page ${i + 1}`, { x: 80, y: 1200, size: 72 });
  return {
    photos: made.photos.map((b, i) => ({
      name: `IMG_10${i}.jpg`,
      mimeType: "image/jpeg",
      buffer: Buffer.from(b),
    })),
    single: { name: "IMG_200.jpg", mimeType: "image/jpeg", buffer: Buffer.from(made.single) },
    // The browser records WebM; named .mp4 like a phone's export (the player reads what's inside).
    video: { name: "clip.mp4", mimeType: "video/mp4", buffer: Buffer.from(made.video) },
    pdf: { name: "guide.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) },
  };
}

/** The team's writes this walk needs on top of stubTeam: new links, saving posts, uploads, deleting files. */
async function stubTeamWrites(page: Page, db: Db) {
  const uploaded = new Map<string, { body: Buffer; type: string }>();
  await page.route("**/rest/v1/review_links**", (r) => {
    const req = r.request();
    if (req.method() !== "POST") return r.fallback();
    const body = req.postDataJSON() as Row;
    const row = {
      id: body.id,
      client_id: CLIENT,
      name: body.name,
      reviewer_name: body.reviewer_name ?? null,
      created_at: new Date().toISOString(),
      share_token: "W".repeat(43),
      expires_at: "2030-01-10T04:59:00.000Z",
      revoked_at: null,
      client_opened_at: null,
      client_opened_name: null,
      round: 1,
    };
    db.links.unshift(row);
    return r.fulfill(json(storedLink(row), 201));
  });
  await page.route("**/rest/v1/rpc/save_review_post", (r) => {
    const { p_post, p_versions, p_is_new } = r.request().postDataJSON() as {
      p_post: Row;
      p_versions: Row[];
      p_is_new: boolean;
    };
    const now = new Date().toISOString();
    const old = db.posts.find((p) => p.id === p_post.id);
    const before = old ? versionsOf(old) : [];
    // As the database does: a version keeps its status unless what it shows changed (then back to To review).
    const reset = old
      ? versionsReset(
          { post: old as never, versions: before as never },
          { post: p_post as never, versions: p_versions as never },
        )
      : [];
    const versions = p_versions.map((v) => {
      const was = before.find((b) => b.platform === v.platform);
      const back = !was || reset.includes(String(v.platform));
      return {
        ...v,
        status: back ? "to_review" : was.status,
        decided_by_name: back ? null : (was.decided_by_name ?? null),
        decided_at: back ? null : (was.decided_at ?? null),
        changed_after_approval: !!was && back && was.status === "approved",
        updated_at: back ? now : was.updated_at,
      };
    });
    const row = {
      ...(old ?? { created_at: now, sent_at: null }),
      ...p_post,
      kind: p_post.kind ?? "post",
      updated_at: now,
      versions,
    };
    if (p_is_new) db.posts.push(row);
    else Object.assign(old!, row);
    return r.fulfill({ status: 204, body: "" });
  });
  // Reading one post back after a save (?id=eq.…): that row, as an object.
  await page.route("**/rest/v1/review_posts**", (r) => {
    const id = new URL(r.request().url()).searchParams.get("id")?.replace("eq.", "");
    if (r.request().method() !== "GET" || !id) return r.fallback();
    return r.fulfill(json(storedPost(db.posts.find((p) => p.id === id)!)));
  });
  await page.route("**/storage/v1/object/upload/sign/review-media/**", (r) => {
    const path = decodeURIComponent(
      new URL(r.request().url()).pathname.split("/object/upload/sign/review-media/")[1],
    );
    if (r.request().method() === "POST")
      return r.fulfill(json({ url: `/object/upload/sign/review-media/${path}?token=t` }));
    // The upload is multipart (as storage-js sends it): keep the file part's bytes and type.
    const raw = r.request().postDataBuffer();
    const boundary = /boundary=(.+)$/.exec(r.request().headers()["content-type"] ?? "")?.[1];
    if (raw && boundary) {
      for (const part of raw.toString("latin1").split(`--${boundary}`)) {
        const type = /content-type: *([^\r\n]+)/i.exec(part)?.[1];
        const start = part.indexOf("\r\n\r\n");
        if (!type || start < 0) continue;
        const bytes = part.slice(start + 4).replace(/\r\n$/, "");
        uploaded.set(path, { body: Buffer.from(bytes, "latin1"), type });
      }
    }
    return r.fulfill(json({ Key: `review-media/${path}` }));
  });
  // The files just uploaded, served back at their signed URL, so the cards and previews show the real thing.
  await page.route("**/storage/v1/object/sign/review-media/**", (r) => {
    const path = new URL(r.request().url()).pathname.split("/object/sign/review-media/")[1];
    const file = r.request().method() === "GET" && uploaded.get(decodeURIComponent(path));
    if (!file) return r.fallback();
    return r.fulfill({
      status: 200,
      contentType: file.type,
      // pdf.js fetches the document (cross-origin, like the real signed URLs).
      headers: { "access-control-allow-origin": "*" },
      body: file.body,
    });
  });
  await page.route("**/storage/v1/object/list/review-media", (r) => r.fulfill(json([])));
  await page.route("**/storage/v1/object/review-media", (r) => r.fulfill(json([])));
  /** The client's browser: the same uploaded files at the function's signed URLs. */
  return (context: BrowserContext) =>
    context.route(`${MEDIA}/**`, (r) => {
      const file = uploaded.get(decodeURIComponent(new URL(r.request().url()).pathname.slice(1)));
      if (!file) return r.fallback();
      return r.fulfill({
        status: 200,
        contentType: file.type,
        // pdf.js fetches the document (cross-origin, like the real signed URLs).
        headers: { "access-control-allow-origin": "*" },
        body: file.body,
      });
    });
}

test.describe("A real week (overnight walkthrough)", () => {
  test.use({ actionTimeout: 15_000 });
  test("new link, five real posts, send, the client decides, fix, approve, all done", async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const shots = process.env.WALK_SHOTS;
    const shot = async (p: Page, name: string) => {
      // The team's pages scroll; the client's are fitted to the screen, and a full-page capture would resize it
      // under an open sheet.
      if (shots)
        await p.screenshot({
          path: `${shots}/${info.project.name}-${name}.png`,
          fullPage: p === page,
        });
    };
    const db: Db = { links: [], posts: [], comments: [], reads: [], calls: [], sends: [] };
    await stubTeam(page, db);
    const serveUploads = await stubTeamWrites(page, db);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const files = await (async () => {
      await page.goto("/");
      return realFiles(page);
    })();

    // A first-time team member: no links yet.
    await ready(page, "/review");
    await shot(page, "01-review-empty");
    await page.getByRole("button", { name: "New link" }).first().click();
    const newLink = page.getByRole("dialog", { name: "New review link" });
    await newLink.getByLabel("Name").fill("OBU · Week 1");
    await newLink.getByRole("button", { name: "Make link" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "OBU · Week 1" })).toBeVisible();
    await shot(page, "02-link-empty");

    // Who reviews for the client.
    await page.getByRole("button", { name: "Link settings" }).click();
    const settings = page.getByRole("dialog", { name: "Link settings" });
    await settings.getByLabel("Reviewer name").fill("Doug");
    await settings.getByLabel("Name", { exact: true }).click();
    await expect.poll(() => db.links[0].reviewer_name).toBe("Doug");
    await page.keyboard.press("Escape");

    const addPost = async () => {
      await page.getByRole("button", { name: "Add post" }).click();
      await page.getByRole("list", { name: "Add" }).getByRole("button", { name: /^Post/ }).click();
      await expect(page.getByRole("heading", { name: "New post" })).toBeVisible();
      // Polish round: nothing is ticked on a new post; each of these starts on Instagram.
      await turnOn("Instagram");
    };
    const input = () => page.getByTestId("review-file-input");
    const versions = () => page.getByRole("list", { name: "Versions" });
    const turnOn = (name: string) =>
      versions()
        .getByRole("button", { name: `Turn on ${name}`, exact: true })
        .click();
    const done = () => expect(page.getByRole("progressbar")).toHaveCount(0);
    const save = async () => {
      await page.getByRole("button", { name: "Add to review link" }).click();
      await expect(page.getByText("Added to OBU · Week 1")).toBeVisible();
      // The address follows the saved post before going back.
      await expect(page).not.toHaveURL(/\/new$/);
      await page.getByRole("link", { name: "OBU · Week 1" }).first().click();
      await expect(page.getByRole("heading", { level: 1, name: "OBU · Week 1" })).toBeVisible();
    };

    // 1. A 6-photo carousel on Instagram and Facebook.
    await addPost();
    await input().setInputFiles(files.photos);
    await expect(page.getByTestId("review-thumb")).toHaveCount(6);
    await done();
    await page
      .getByLabel("Main caption")
      .fill("Hunger was never the problem. Six things we learned this year.\n\n#OurBestUs #GLP1");
    await turnOn("Facebook");
    await page.getByLabel("Goes live").fill("2026-12-28T12:00");
    await shot(page, "03-carousel-filled");
    await save();

    // 2. One wide photo on Instagram and LinkedIn.
    await addPost();
    await input().setInputFiles([files.single]);
    await done();
    await page
      .getByLabel("Main caption")
      .fill("Small steps count. A walk after dinner is a start.");
    await turnOn("LinkedIn");
    await page.getByLabel("Goes live").fill("2026-12-29T12:00");
    await shot(page, "04-single-filled");
    await save();

    // 3. A video: Instagram Reel and TikTok.
    await addPost();
    await input().setInputFiles([files.video]);
    await done();
    await page.getByLabel("Main caption").fill("30 seconds on why we start slow. #OurBestUs");
    await turnOn("TikTok");
    await page.getByLabel("Goes live").fill("2026-12-30T12:00");
    await shot(page, "05-video-filled");
    await save();

    // 4. Text only, on X.
    await addPost();
    await page
      .getByLabel("Main caption")
      .fill("Hunger isn’t a willpower problem. It’s biology. We treat it like it.");
    await turnOn("X");
    await page.getByLabel("Goes live").fill("2026-12-31T12:00");
    await shot(page, "06-text-filled");
    await save();

    // 5. A LinkedIn document.
    await addPost();
    await input().setInputFiles([files.pdf]);
    await done();
    await page.getByLabel("Main caption").fill("Our 8-page guide to the first month.");
    await page.getByLabel("Goes live").fill("2027-01-01T12:00");
    await shot(page, "07-pdf-filled");
    await save();

    await expect(page.getByRole("article")).toHaveCount(5);
    await expect(page.getByTestId("cover-page")).toBeVisible();
    await shot(page, "08-link-five");

    // Preview as client, before sending: the five posts, marked as a preview.
    const href = (await page
      .getByRole("link", { name: "Preview as client" })
      .getAttribute("href"))!;
    const preview = await clientPage(browser, info, db);
    await serveUploads(preview.context());
    await preview.goto(new URL(href, "http://x").pathname + "?preview=1");
    await preview.getByRole("button", { name: "Start with post 1" }).click();
    await expect(preview.getByTestId("draft-preview")).toContainText("not sent to Doug yet");
    await expect(preview.getByRole("navigation", { name: "Posts" }).first()).toContainText(
      /Post 1 of 5/,
    );
    await shot(preview, "09-preview");
    await preview.context().close();

    // Send to client (just the link).
    await page.getByRole("button", { name: "Send to client" }).click();
    const send = page.getByRole("dialog", { name: "Send OBU · Week 1 to Doug?" });
    await expect(send).toBeVisible();
    await shot(page, "10-send");
    await send.getByRole("button", { name: "Just copy the link" }).click();
    await expect(page.getByText("Sent to Doug. Link copied.")).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());

    // The client: approves the carousel, a box note and changes on the photo's Instagram, approves the rest.
    const client = await clientPage(browser, info, db);
    await serveUploads(client.context());
    await openAsClient(client, new URL(copied).pathname.slice(3), { intro: true });
    const intro = client.getByRole("dialog", { name: "Hi Doug, OBU · Week 1 is ready for you" });
    await expect(intro).toBeVisible();
    await shot(client, "11-client-intro");
    await intro.getByRole("button", { name: "Start with post 1" }).click();
    const area = postArea(client);
    const nameAsk = client.getByRole("dialog", { name: "What’s your name?" });
    const giveName = async () => {
      if (await nameAsk.isVisible().catch(() => false)) {
        await nameAsk.getByRole("button", { name: "Continue" }).click();
        await expect(nameAsk).toBeHidden();
      }
    };
    const approveThis = async () => {
      const all = area.getByRole("button", { name: /approve all \d platforms at once/i });
      if (await all.isVisible()) await all.click();
      else
        await area
          .getByRole("button", { name: /^Approve / })
          .first()
          .click();
      await giveName();
    };
    await expect(area.getByRole("heading", { level: 1 })).toContainText("Hunger was never");
    await shot(client, "12-client-post1");
    // Offline: the decision says so and nothing changes; back online it goes through.
    await client.context().setOffline(true);
    await approveThis();
    await expect(client.getByText(/You’re offline\. Nothing on screen is lost/)).toBeVisible();
    expect(versionsOf(db.posts[0]).map((v) => v.status)).toEqual(["to_review", "to_review"]);
    await client.context().setOffline(false);
    await approveThis();
    await expect(area.getByRole("heading", { level: 1 })).toContainText("Small steps");

    // A box on the photo, then changes asked on Instagram.
    const drag = async (target: ReturnType<Page["getByRole"]>) => {
      const b = (await target.boundingBox())!;
      await client.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.3);
      await client.mouse.down();
      await client.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.6, { steps: 6 });
      await client.mouse.up();
    };
    if (isWide(client)) {
      await area.getByRole("button", { name: "Open “In the feed” big" }).click();
      const big = client.getByRole("dialog", { name: /^Instagram, / });
      await drag(big.getByRole("button", { name: "Leave a note on the post" }));
      const pop = big.getByRole("form", { name: "New note" });
      await pop.getByLabel("New note", { exact: true }).fill("This corner is too dark");
      await pop.getByRole("button", { name: "Add note" }).click();
      await giveName();
      await expect(big.getByRole("button", { name: "Box 1", exact: true })).toBeVisible();
      await shot(client, "13-client-box");
      await client.keyboard.press("Escape");
      await expect(big).toBeHidden();
    } else {
      const target = area.getByRole("button", { name: "Leave a note on the post" }).first();
      await target.scrollIntoViewIfNeeded();
      if (isPhone(client)) await target.tap();
      else await drag(target);
      const sheet = client.getByRole("dialog", { name: /^Note \d on Instagram/ });
      // The tap's own click must not close the sheet it opened (it lands on the new backdrop).
      await client.waitForTimeout(500);
      await expect(sheet).toBeVisible();
      await sheet.getByRole("textbox", { name: "Your note" }).fill("This corner is too dark");
      await shot(client, "13-client-box");
      await sheet.getByRole("button", { name: "Add note" }).click();
      await giveName();
    }
    await expect.poll(() => db.comments.length).toBe(1);
    await area.getByRole("button", { name: "Ask for changes" }).first().click();
    await client
      .getByRole("textbox", { name: "What should change on Instagram?" })
      .fill("A warmer photo, please");
    await (
      isWide(client)
        ? notesOn(client, "Instagram")
        : client.getByRole("dialog", { name: "Ask for changes" })
    )
      .getByRole("button", { name: "Ask for changes" })
      .click();
    await expect(client.getByText("Changes asked on Instagram. On to LinkedIn.")).toBeVisible();
    await shot(client, "14-client-changes");
    await approveThis();
    for (const title of ["30 seconds", "Hunger isn’t", "Our 8-page guide"]) {
      await expect(area.getByRole("heading", { level: 1 })).toContainText(title);
      await shot(client, `15-client-${title.slice(0, 6).replace(/\W/g, "")}`);
      await approveThis();
    }
    await expect(client.getByRole("main").getByRole("listitem").nth(1)).toContainText(/changes/i);
    await shot(client, "16-client-end");
    expect(
      db.posts.map((p) =>
        versionsOf(p)
          .map((v) => `${v.platform}:${v.status}`)
          .join(","),
      ),
    ).toEqual([
      "instagram:approved,facebook:approved",
      "instagram:changes,linkedin:approved",
      "instagram:approved,tiktok:approved",
      "x:approved",
      "linkedin:approved",
    ]);

    // The team: the photo's card says what Doug asked; open it and look.
    await page.reload();
    await page.locator("h1").first().waitFor();
    await shot(page, "17-team-after-client");

    // The team fixes it (a new photo and caption), saves it back to Doug, and lets him know.
    await page
      .getByRole("article")
      .filter({ hasText: "Small steps" })
      .getByRole("link")
      .first()
      .click();
    await expect(page.getByRole("heading", { name: /Small steps/ }).first()).toBeVisible();
    await shot(page, "18-team-open-changes");
    await page
      .getByLabel("Main caption")
      .fill("Small steps count. A warm walk after dinner is a start.");
    await page.getByRole("button", { name: "Add to review link" }).click();
    const back = page.getByRole("dialog").filter({ hasText: /LinkedIn/ });
    if (await back.isVisible().catch(() => false)) {
      await shot(page, "19-team-send-back");
      await back.getByRole("button", { name: "Save and send back" }).click();
    }
    await expect(page.getByText("Added to OBU · Week 1")).toBeVisible();
    await page.getByRole("link", { name: "OBU · Week 1" }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "OBU · Week 1" })).toBeVisible();
    await shot(page, "20-team-after-fix");

    // Doug looks again: the fixed post is the one to review; he approves it, and it's all done.
    await client.reload();
    await client.locator("h1").first().waitFor();
    await shot(client, "21-client-again");
    await expect(area.getByRole("heading", { level: 1 })).toContainText("Small steps");
    await approveThis();
    await expect(
      client.getByRole("heading", { level: 1, name: "That’s everything, thank you!" }),
    ).toBeVisible();
    await shot(client, "22-client-all-done");
    expect(db.posts.flatMap((p) => versionsOf(p).map((v) => v.status))).toEqual(
      Array(8).fill("approved"),
    );
    await page.reload();
    await page.locator("h1").first().waitFor();
    await expect(page.getByText("All approved")).toBeVisible();
    await shot(page, "23-team-all-approved");
    await client.context().close();
  });
});

// Round F (15 Dec 2026, 23c 7972:2): the profile screens show this post, the client's real latest posts (from its own
// pulled accounts) and Review posts approved elsewhere, with "On <date> / After all N".
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const tile = (key: string, date: string, colour: string, caption = "") => ({
  key,
  date,
  caption,
  format: "image",
  media: { key, type: "image", url: `${MEDIA}/grid/${colour}.png`, width: null, height: null },
});
const sources = (scope: Locator) =>
  scope
    .locator('[data-testid="this-post"], [data-testid="grid-tile"]')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.source ?? "this"));

test.describe("Real profile grid (Round F)", () => {
  test("the client: real posts after this one, On 14 Dec / After all 3, followers; Facebook as a list", async ({
    browser,
  }, info) => {
    const db = freshDb();
    // p-1 (14 Dec) to review; p-2 (16 Dec) approved; p-3 (18 Dec) to review.
    db.posts = [
      post("p-1", "Hunger was never the problem", "2026-12-14T17:00:00.000Z", "blue"),
      post("p-2", "Small steps", "2026-12-16T17:00:00.000Z", "green", {
        client_status: "approved",
      }),
      post("p-3", "Walk it off", "2026-12-18T17:00:00.000Z", "red"),
    ].map(storedPost);
    db.grid = {
      instagram: {
        pulled_at: daysAgo(2),
        followers: 1248,
        real: [
          tile("real:r1", "2026-12-10T15:00:00Z", "green"),
          tile("real:r2", "2026-12-05T15:00:00Z", "red"),
        ],
        approved: [
          tile("other-week", "2026-12-17T17:00:00Z", "blue"),
          tile("too-late", "2026-12-20T17:00:00Z", "blue"),
        ],
      },
      facebook: {
        pulled_at: daysAgo(2),
        followers: 12_400,
        real: [
          tile("real:f1", "2026-12-11T15:00:00Z", "green", "Our clinic hours over the holidays"),
        ],
        approved: [],
      },
    };
    const client = await clientPage(browser, info, db);
    await openAsClient(client);
    await expect(
      client.getByRole("heading", { name: "Hunger was never the problem" }),
    ).toBeVisible();

    let profile: Locator;
    if (isWide(client)) profile = client.getByTestId("stage-profile");
    else {
      await client
        .getByRole("radiogroup", { name: "View" })
        .getByRole("radio", { name: "Profile" })
        .click();
      profile = client.locator("main");
    }
    const grid = profile.getByTestId("profile-grid");
    // On 14 Dec: this post, then the pulled posts (the approved ones go live later), no grey tiles.
    await expect.poll(() => sources(grid)).toEqual(["this", "real", "real"]);
    await expect(grid.locator('[aria-hidden="true"].aspect-\\[3\\/4\\]')).toHaveCount(0);
    await expect(profile.getByTestId("stat-value")).toHaveText("1,248");
    await expect(client.getByText("From your accounts, pulled 2 days ago")).toBeVisible();
    const sw = client.getByRole("radiogroup", { name: "Profile grid" });
    await expect(sw.getByRole("radio", { name: "On 14 Dec" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    // The stage's phone is short: its screen scrolls to the grid, as a person would.
    await grid.evaluate((el) => el.scrollIntoView({ block: "center" }));
    if (isWide(client))
      await expect(client.getByTestId("stage-profile")).toHaveScreenshot("grid-on.png");

    // After all 3: every post on the link and what's approved up to its last day (18 Dec), newest first.
    await sw.getByRole("radio", { name: "After all 3" }).click();
    await expect
      .poll(() => sources(grid))
      .toEqual(["link", "approved", "link", "this", "real", "real"]);
    // The stage's phone is short: its screen scrolls to the grid, as a person would.
    await grid.evaluate((el) => el.scrollIntoView({ block: "center" }));
    if (isWide(client))
      await expect(client.getByTestId("stage-profile")).toHaveScreenshot("grid-after.png");
    expect(db.calls.filter((c) => c.action === "profile").map((c) => c.platform)).toEqual([
      "instagram",
    ]);

    // Facebook's page is a list: this post, then the pulled post as a row.
    if (isWide(client)) {
      await client.getByRole("radio", { name: /^Facebook/ }).click();
      const fb = client.getByTestId("stage-profile");
      // The switch stays on After all: the link's other two posts above this one, the pulled post below.
      await expect(fb.getByTestId("grid-post")).toHaveCount(3);
      await client.getByRole("radio", { name: "On 14 Dec" }).click();
      await expect(fb.getByTestId("grid-post")).toHaveCount(1);
      await expect(fb.getByText("Our clinic hours over the holidays")).toBeVisible();
      await expect(fb.getByTestId("stat-value")).toHaveText("12.4K");
    }
    await noSidewaysScroll(client);
    await client.context().close();
  });

  test("the client: no pulled posts and nothing approved → this post and grey tiles, no switch for one post", async ({
    browser,
  }, info) => {
    const db = freshDb();
    db.posts = [
      post("p-1", "Hunger was never the problem", "2026-12-14T17:00:00.000Z", "blue"),
    ].map(storedPost);
    const client = await clientPage(browser, info, db);
    await openAsClient(client);
    let profile: Locator;
    if (isWide(client)) profile = client.getByTestId("stage-profile");
    else {
      await client
        .getByRole("radiogroup", { name: "View" })
        .getByRole("radio", { name: "Profile" })
        .click();
      profile = client.locator("main");
    }
    await expect.poll(() => db.calls.some((c) => c.action === "profile")).toBe(true);
    const grid = profile.getByTestId("profile-grid");
    await expect(grid.getByTestId("this-post")).toBeVisible();
    await expect(grid.locator("> span")).toHaveCount(12);
    await expect(profile.getByTestId("stat-value")).toHaveCount(0);
    await expect(client.getByRole("radiogroup", { name: "Profile grid" })).toHaveCount(0);
    await client.context().close();
  });

  test("the team: the same grid from the client's own pull and approved posts (with RLS)", async ({
    page,
  }) => {
    const db = freshDb();
    await stubTeam(page, db);
    // The team reads the tables itself: its own is_self row, the newest pull, its posts and followers.
    await page.route("**/rest/v1/competitors**", (r) =>
      r.fulfill(
        json(
          new URL(r.request().url()).searchParams.get("is_self") === "eq.true"
            ? [{ id: "self-1" }]
            : [],
        ),
      ),
    );
    await page.route("**/rest/v1/pulls**", (r) =>
      r.fulfill(
        json([{ id: "pull-1", started_at: daysAgo(3), finished_at: daysAgo(3), carried: {} }]),
      ),
    );
    await page.route("**/rest/v1/posts**", (r) =>
      r.fulfill(
        json([
          {
            id: "r1",
            external_id: "x1",
            posted_at: "2026-12-10T15:00:00Z",
            caption: "",
            format: "image",
            thumbnail_path: `${CLIENT}/pull-1/green.png`,
          },
          {
            id: "r2",
            external_id: "x2",
            posted_at: "2026-12-05T15:00:00Z",
            caption: "",
            format: "image",
            thumbnail_path: `${CLIENT}/pull-1/red.png`,
          },
        ]),
      ),
    );
    await page.route("**/rest/v1/pull_tasks**", (r) => r.fulfill(json([{ followers: 980 }])));
    await page.route("**/rest/v1/review_versions**", (r) =>
      r.fulfill(
        json([
          {
            platform: "instagram",
            status: "approved",
            format: "post",
            caption: null,
            media: null,
            post: {
              id: "elsewhere",
              review_link_id: "link-9",
              kind: "post",
              goes_live_at: "2026-12-15T17:00:00Z",
              caption: "From another week",
              media: [
                { path: `${CLIENT}/elsewhere/blue.png`, type: "image", width: 1080, height: 1350 },
              ],
            },
          },
        ]),
      ),
    );
    await page.route("**/storage/v1/object/sign/post-thumbs**", (r) => {
      if (r.request().method() === "GET")
        return r.fulfill({
          status: 200,
          contentType: "image/png",
          body: solidPng(colourOf(new URL(r.request().url()).pathname), 40, 50),
        });
      const { paths } = r.request().postDataJSON() as { paths: string[] };
      return r.fulfill(
        json(
          paths.map((p) => ({
            path: p,
            signedURL: `/object/sign/post-thumbs/${p}?token=t`,
            error: null,
          })),
        ),
      );
    });
    await ready(page, "/review/link-4/p-1");
    const preview = page.getByRole("region", { name: "Preview" });
    await preview
      .getByRole("radiogroup", { name: "View" })
      .getByRole("radio", { name: "Profile" })
      .click();
    const grid = preview.getByTestId("profile-grid");
    // On 14 Dec: the approved post from another week goes live on the 15th, after this one.
    await expect.poll(() => sources(grid)).toEqual(["this", "real", "real"]);
    await expect(preview.getByTestId("stat-value")).toHaveText("980");
    await expect(preview.getByText("From OBU Health’s accounts, pulled 3 days ago")).toBeVisible();
    await preview.getByRole("radio", { name: "After all 3" }).click();
    await expect
      .poll(() => sources(grid))
      .toEqual(["link", "link", "approved", "this", "real", "real"]);
    await expect(grid.getByTestId("grid-tile").first().locator("img")).toBeVisible();
    await grid.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await expect(preview.locator("figure").first()).toHaveScreenshot("team-grid-after.png");
  });
});

test.describe("Polish round (client)", () => {
  /** The client's notes: the panel on a computer, the "N notes" sheet on tablets and phones. */
  const openNotes = async (client: Page) => {
    if (isWide(client)) return notesOn(client, "Instagram");
    await postArea(client)
      .getByRole("button", { name: /\d+ notes?/ })
      .click();
    return client.getByRole("dialog", { name: /Notes/ });
  };

  test("the guided tour: after the intro, Next / Back / Skip, once per link, ? plays it again", async ({
    browser,
  }, info) => {
    const db = freshDb();
    const client = await clientPage(browser, info, db, { tour: true });
    await openAsClient(client);
    const tour = client.getByTestId("guided-tour");
    const card = tour.getByRole("dialog");
    await expect(card).toBeVisible();
    // The platform tabs first (the post has Instagram and Facebook), pointed at on the page.
    await expect(card).toContainText(/^1 of [34]/);
    await expect(card.getByRole("heading")).toHaveText("One tab per platform");
    await expect(tour.getByTestId("tour-spotlight")).toBeVisible();
    await expect(card).toBeFocused();
    await card.getByRole("button", { name: "Next" }).click();
    await expect(card.getByRole("heading")).toHaveText("Leave a note on the post");
    await expect(card).toContainText(
      isWide(client) ? "Click a spot, or drag a box" : "Tap a spot on the post",
    );
    await expect(client).toHaveScreenshot("client-tour.png");
    await card.getByRole("button", { name: "Back" }).click();
    await expect(card.getByRole("heading")).toHaveText("One tab per platform");
    // To the end: Approve / Ask for changes, then Done.
    for (let i = 0; i < 5 && !(await card.getByRole("button", { name: "Done" }).isVisible()); i++)
      await card.getByRole("button", { name: "Next" }).click();
    await expect(card.getByRole("heading")).toHaveText("Approve or ask for changes");
    await card.getByRole("button", { name: "Done" }).click();
    await expect(tour).toHaveCount(0);

    // Once per link on this device.
    await client.reload();
    await client.locator("h1").first().waitFor();
    await client.waitForTimeout(300);
    await expect(tour).toHaveCount(0);

    // "?" in the top bar plays it again; Esc (or Skip) ends it.
    await client.getByTestId("tour-replay").click();
    await expect(card).toBeVisible();
    await expect(card.getByRole("heading")).toHaveText("One tab per platform");
    await client.keyboard.press("Escape");
    await expect(tour).toHaveCount(0);
    await client.getByTestId("tour-replay").click();
    await card.getByRole("button", { name: "Skip" }).click();
    await expect(tour).toHaveCount(0);
    if (isPhone(client)) await tapTargetsOk(client);
    await client.context().close();
  });

  test("the client edits and deletes their own notes, until the team replies", async ({
    browser,
  }, info) => {
    const KEY = "k".repeat(43);
    const mine = await keyHash(KEY);
    const db = freshDb();
    const note = (id: string, body: string, over: Row = {}): Row => ({
      id,
      post_id: "p-1",
      author_name: "Doug",
      author_kind: "client",
      body,
      slide: 0,
      pin_x: null,
      pin_y: null,
      platform: "instagram",
      round_id: "link-4:r2",
      parent_id: null,
      hidden_from_client: false,
      client_key_hash: mine,
      resolved_at: null,
      created_at: "2026-12-15T10:00:00Z",
      ...over,
    });
    db.comments = [
      note("c-1", "Make the logo smaller"),
      note("c-2", "Never mind this one"),
      note("c-3", "From another browser", { client_key_hash: "0".repeat(64) }),
      note("c-4", "Answered already"),
      {
        ...note("c-5", "We’ll fix it.", { parent_id: "c-4" }),
        author_kind: "team",
        author_name: "Ryan",
        client_key_hash: null,
      },
    ];
    const client = await clientPage(browser, info, db);
    await client.addInitScript((key) => localStorage.setItem("review_note_key", key), KEY);
    await openAsClient(client);
    const notes = await openNotes(client);
    const item = (text: string) => notes.getByTestId("comment").filter({ hasText: text });
    // Only this browser's notes, with no reply from the team, can change.
    await expect(item("Make the logo smaller").getByRole("button", { name: "Edit" })).toBeVisible();
    await expect(item("From another browser").getByRole("button", { name: "Edit" })).toHaveCount(0);
    await expect(item("Answered already").getByRole("button", { name: "Edit" })).toHaveCount(0);
    expect(db.calls.find((c) => c.action === "load")?.note_key).toBe(KEY);

    // Edit: Enter saves, "(edited)" shows.
    await item("Make the logo smaller").getByRole("button", { name: "Edit" }).click();
    const box = notes.getByLabel("Change your note");
    await expect(box).toBeFocused();
    await box.fill("Make the logo a bit smaller");
    await box.press("Enter");
    await expect(item("Make the logo a bit smaller")).toContainText("(edited)");
    expect(db.comments.find((c) => c.id === "c-1")).toMatchObject({
      body: "Make the logo a bit smaller",
    });
    // Esc cancels an edit.
    await item("Make the logo a bit smaller").getByRole("button", { name: "Edit" }).click();
    await notes.getByLabel("Change your note").fill("Something else");
    await notes.getByLabel("Change your note").press("Escape");
    await expect(item("Make the logo a bit smaller")).toBeVisible();

    // Delete asks first, in our own dialog.
    await item("Never mind this one").getByRole("button", { name: "Delete" }).click();
    const confirm = client.getByRole("dialog", { name: "Delete this note?" });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Delete note" }).click();
    await expect(notes.getByText("Never mind this one")).toHaveCount(0);
    expect(db.comments.some((c) => c.id === "c-2")).toBe(false);

    // The team replies meanwhile: the function says locked, the page loads again and the buttons go.
    db.comments.push({
      ...note("c-6", "Done.", { parent_id: "c-1" }),
      author_kind: "team",
      author_name: "Ryan",
      client_key_hash: null,
    });
    await item("Make the logo a bit smaller").getByRole("button", { name: "Edit" }).click();
    await notes.getByLabel("Change your note").fill("Too late");
    await notes.getByRole("button", { name: "Save" }).click();
    await expect(
      client.getByText("The team has replied to this note or closed it, so it can’t change now."),
    ).toBeVisible();
    await expect(
      item("Make the logo a bit smaller").getByRole("button", { name: "Edit" }),
    ).toHaveCount(0);
    await client.context().close();
  });

  test("where notes go: a hover hint on the phones, and on the profile a link to the feed", async ({
    browser,
  }, info) => {
    const db = freshDb();
    const client = await clientPage(browser, info, db);
    await openAsClient(client);
    const area = postArea(client);
    if (isWide(client)) {
      const feed = area.getByTestId("stage-feed");
      const hint = feed.getByTestId("note-hover-hint");
      await expect(hint).toHaveCSS("opacity", "0");
      await feed.hover();
      await expect(hint).toHaveCSS("opacity", "1");
      await expect(hint).toHaveText("Click to add a note");
      await expect(area.getByTestId("stage-profile").getByTestId("note-hover-hint")).toHaveCount(0);
      // The profile says where notes go; its link opens the feed big.
      await area.getByTestId("profile-note-hint").getByRole("button").click();
      const gallery = client
        .getByRole("dialog")
        .filter({ has: client.getByRole("radiogroup", { name: "View" }) });
      await expect(gallery.getByRole("radio", { name: "In the feed" })).toBeChecked();
      // In the gallery, the profile view says it too, and switches back.
      await gallery.getByRole("radio", { name: /profile/i }).click();
      await gallery.getByTestId("profile-note-hint").getByRole("button").click();
      await expect(gallery.getByRole("radio", { name: "In the feed" })).toBeChecked();
    } else {
      await area.getByRole("radio", { name: /Profile/ }).click();
      const hint = area.getByTestId("profile-note-hint");
      await expect(hint).toContainText("Notes go on the feed or opened view.");
      await hint.getByRole("button").click();
      await expect(area.getByRole("radio", { name: "Feed" })).toBeChecked();
      await expect(area.getByTestId("profile-note-hint")).toHaveCount(0);
    }
    await client.context().close();
  });

  test("the post rail: outlines, numbers and dots are whole", async ({ browser }, info) => {
    test.skip(info.project.name !== "desktop-1440", "the rail is on computers only");
    const db = freshDb();
    const client = await clientPage(browser, info, db);
    await openAsClient(client);
    const rail = client.getByTestId("post-rail");
    // Nothing sticks out of the scrolling rail (which would be clipped).
    const clipped = await rail.evaluate((nav) => {
      const box = nav.getBoundingClientRect();
      return [...nav.querySelectorAll("li button, li button span")]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          // The current post's ring sits 4 px outside its button; the number badge has no ring.
          const ring = el.tagName === "BUTTON" ? 4 : 0;
          return r.left - ring < box.left || r.right + ring > box.right || r.top - ring < box.top;
        })
        .map((el) => {
          const r = el.getBoundingClientRect();
          return `${el.tagName} ${el.className} ${r.left - box.left},${box.right - r.right},${r.top - box.top}`;
        });
    });
    expect(clipped).toEqual([]);
    await rail.getByRole("button").nth(1).hover();
    await expect(client.getByTestId("rail-tip")).toContainText("Small steps");
    await expect(rail).toHaveScreenshot("client-rail.png");
  });
});

test.describe("Polish round (team notes)", () => {
  test("the notes rail: one line each until opened, Expand all / Collapse all, and @mentions", async ({
    page,
  }) => {
    const db = freshDb();
    db.links = [link({ reviewer_name: "Doug" })];
    const n = (id: string, body: string, over: Row = {}): Row => ({
      id,
      post_id: "p-1",
      author_name: "Doug",
      author_kind: "client",
      body,
      slide: 0,
      pin_x: 20,
      pin_y: 30,
      box_w: null,
      box_h: null,
      view: "feed",
      platform: "instagram",
      round_id: "link-4:r2",
      parent_id: null,
      hidden_from_client: false,
      mentions: [],
      resolved_at: null,
      created_at: "2026-12-15T10:00:00Z",
      ...over,
    });
    db.comments = [
      n("n-1", "Could the logo be a little smaller? It fights with the headline right now."),
      n("n-2", "Love the colours", { pin_x: 60, pin_y: 60 }),
      n("n-3", "Old one, done", { resolved_at: "2026-12-15T11:00:00Z" }),
    ];
    await stubTeam(page, db);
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
            id: "00000000-0000-4000-8000-000000000002",
            email: "sam@breakthirty.com",
            full_name: "Sam Rivers",
            role: "member",
            disabled_at: null,
            last_sign_in_at: null,
            created_at: "2026-11-01T00:00:00Z",
          },
        ]),
      ),
    );
    await ready(page, "/review/link-4/p-1");
    const rail = await openNotes(page);
    const item = (text: string) => rail.getByTestId("comment").filter({ hasText: text });
    // One line each; the buttons show once a note is opened.
    await expect(item("Could the logo")).toBeVisible();
    await expect(item("Could the logo").getByRole("button", { name: "Resolve" })).toHaveCount(0);
    await expect(item("Could the logo").getByTestId("note-line").locator("span").first()).toHaveCSS(
      "white-space",
      "nowrap",
    );
    // Resolved ones start folded.
    await expect(rail.getByRole("button", { name: "Resolved (1)" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await item("Could the logo").getByTestId("note-line").click();
    await expect(item("Could the logo").getByRole("button", { name: "Resolve" })).toBeVisible();
    await expect(item("Could the logo").getByTestId("note-toggle")).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    // Expand all opens every note and the resolved ones; Collapse all folds them again.
    await rail.getByRole("button", { name: "Collapse all" }).click();
    await expect(item("Could the logo").getByRole("button", { name: "Resolve" })).toHaveCount(0);
    await rail.getByRole("button", { name: "Expand all" }).click();
    await expect(item("Love the colours").getByRole("button", { name: "Resolve" })).toBeVisible();
    await expect(rail.getByRole("button", { name: "Resolved (1)" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    await expect(item("Old one, done").getByRole("button", { name: "Reopen" })).toBeVisible();
    await expect(page).toHaveScreenshot("notes-rail-expanded.png");
    await rail.getByRole("button", { name: "Collapse all" }).click();
    await expect(rail.getByRole("button", { name: "Expand all" })).toBeVisible();

    // Picking a pin on the phone opens the drawer at its note (closed first: on phones it covers the phone).
    await rail.getByRole("button", { name: "Close" }).click();
    await expect(page.getByTestId("notes-drawer")).toHaveAttribute("data-open", "false");
    await page
      .getByRole("region", { name: "Preview" })
      .getByRole("button", { name: "Pin 2" })
      .first()
      .click();
    await expect(page.getByTestId("notes-drawer")).toHaveAttribute("data-open", "true");
    await expect(item("Love the colours")).toHaveAttribute("data-active", "true");
    await expect(item("Love the colours").getByRole("button", { name: "Resolve" })).toBeVisible();

    // @ lists the team (not me); Enter picks; the note goes with the mention.
    const box = rail.getByLabel("Reply to Doug");
    await box.fill("Thanks @");
    await box.press("End");
    await box.pressSequentially("Sa");
    const list = page.getByTestId("mention-list");
    await expect(list.getByRole("option")).toHaveText([/Sam/]);
    await expect(list).not.toContainText("Fatima");
    await box.press("Enter");
    await expect(box).toHaveValue("Thanks @Sam ");
    await box.pressSequentially("can you look?");
    await box.press("Enter");
    await expect.poll(() => db.comments.at(-1)?.body).toBe("Thanks @Sam can you look?");
    expect(db.comments.at(-1)?.mentions).toEqual(["00000000-0000-4000-8000-000000000002"]);
    await expect(box).toHaveValue("");
    // Deleting the name drops the mention.
    await box.fill("no one here");
    await box.press("Enter");
    await expect.poll(() => db.comments.at(-1)?.body).toBe("no one here");
    expect(db.comments.at(-1)?.mentions ?? []).toEqual([]);
  });
});
