import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { deflateSync } from "node:zlib";
import {
  decideTargets,
  staleVersions,
  type VersionStatus,
} from "../supabase/functions/_shared/review-versions";
import { clientNotes, postFromVersions } from "../supabase/functions/review-public/logic";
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
  await target.route("**/functions/v1/review-public", (r) => {
    const body = r.request().postDataJSON() as Row;
    db.calls.push(body);
    const l = db.links.find((x) => x.share_token === body.token);
    const ended = !l || l.revoked_at != null || Date.parse(String(l.expires_at)) <= Date.now();
    if (ended) return r.fulfill(json({ error: "link_ended" }, 404));
    // Round C: only posts sent to the client, and only the notes it may see (the function's own rule).
    const onLink = db.posts.filter(
      (p) => p.review_link_id === l.id && p.status === "in_review" && p.sent_at,
    );
    const current = String(storedLink(l).current_round_id);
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
          })),
        roundsOf([l]) as { id: string; number: number; kind: "internal" | "client" }[],
        current,
      );
    const publicMedia = (list: Row[], key: string) =>
      list.map((m, i) => ({
        key: `${key}:${i}`,
        type: m.type,
        width: m.width,
        height: m.height,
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
          link: { name: l.name, expires_at: l.expires_at },
          client: {
            name: "OBU Health",
            handles: { instagram: "obuhealth", facebook: "OBU Health", linkedin: "OBU Health" },
            logo: null,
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
              profile_part: p.profile_part ?? null,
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
  await page.route("**/storage/v1/object/sign/review-media**", (r) => {
    const { paths } = r.request().postDataJSON() as { paths: string[] };
    return r.fulfill(
      json(paths.map((p) => ({ path: p, signedURL: `${MEDIA}/${p}`, error: null }))),
    );
  });
}

/** A signed-out browser at this project's size, the way the client opens the link. */
async function clientPage(browser: Browser, info: TestInfo, db: Db): Promise<Page> {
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
  return context.newPage();
}

const isWide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1200;
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
/** Desktop shows one post (list on the left); below 1200 px every post is stacked, each its own region. */
const postArea = (page: Page, title: string) =>
  isWide(page) ? page.locator("main") : page.getByRole("region", { name: title });

async function openAsClient(page: Page, token = TOKEN) {
  await page.goto(`/r/${token}`);
  await page.locator("h1").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}

test.describe("Review link (client)", () => {
  test("copy the link, the client pins a comment and approves, the team sees it", async ({
    page,
    browser,
  }, info) => {
    // Two browsers and the whole flow: ~13 s alone, more when the suite runs in parallel.
    test.slow();
    const db = freshDb();
    await stubTeam(page, db);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);

    // Team: copy the review link from the link's page.
    await ready(page, "/review/link-4");
    await page.getByRole("button", { name: "Copy link", exact: true }).click();
    await expect(page.getByText("Copied the review link for OBU · Week 4")).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(new RegExp(`/r/${TOKEN}$`));

    // Client: opens it signed out.
    const client = await clientPage(browser, info, db);
    await openAsClient(client, new URL(copied).pathname.slice(3));
    await expect(client.getByText("Private link · valid until")).toBeVisible();
    // The link's name is the heading (desktop: above the list; phone: "… for OBU Health" at the top).
    await expect(
      client.getByRole("heading", { level: 1, name: /^OBU · Week 4( for OBU Health)?$/ }),
    ).toBeVisible();
    await noSidewaysScroll(client);
    if (isPhone(client)) await tapTargetsOk(client);
    await expect(client).toHaveScreenshot("client-review.png");

    const first = postArea(client, "Hunger was never the problem");
    if (isWide(client)) {
      // Desktop opens "On a phone": one phone (no profile beside it), whole on screen, no page scroll.
      await expect(first.getByRole("radio", { name: "On a phone" })).toBeChecked();
      const phones = first.getByRole("figure");
      await expect(phones).toHaveCount(1);
      const phone = (await phones.boundingBox())!;
      const viewport = client.viewportSize()!;
      expect(phone.y).toBeGreaterThan(0);
      expect(phone.y + phone.height).toBeLessThanOrEqual(viewport.height);
      expect(phone.width / phone.height).toBeCloseTo(30 / 65, 1);
      expect(
        await client.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
      ).toBeLessThanOrEqual(0);
      // The profile is its own view, still one phone, this post outlined.
      await first.getByRole("radio", { name: "Profile" }).click();
      await expect(phones).toHaveCount(1);
      await expect(first.getByRole("figure", { name: "Instagram profile" })).toBeVisible();
      await expect(first.getByTestId("this-post")).toHaveCount(1);
      // Pins go on the post itself.
      await first.getByRole("radio", { name: "Post" }).click();
    }

    // "Ask for changes" needs words first.
    await expect(first.getByRole("button", { name: "Ask for changes" })).toBeDisabled();
    await expect(
      first.getByText("To ask for changes on Instagram, write what should change first."),
    ).toBeVisible();

    // Click on the media to pin a note, write it, send: the name is asked once.
    const media = first.getByRole("button", { name: "Leave a note on the post" });
    const box = (await media.boundingBox())!;
    await media.click({ position: { x: box.width * 0.25, y: box.height * 0.5 } });
    await expect(first.getByTestId("draft-pin")).toBeVisible();
    await expect(first.getByText("Pinned on the post")).toBeVisible();
    await first.getByLabel("Leave a comment").fill("Can the headline be bigger here?");
    await first.getByRole("button", { name: "Send comment" }).click();

    const dialog = client.getByRole("dialog", { name: "What’s your name?" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Continue" })).toBeDisabled();
    await dialog.getByLabel("Your name").fill("Dana");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(dialog).toBeHidden();

    const sent = first.getByTestId("comment");
    await expect(sent).toHaveCount(1);
    await expect(sent).toContainText("Can the headline be bigger here?");
    await expect(first.getByRole("button", { name: "Pin 1", exact: true })).toBeVisible();
    const call = db.calls.find((c) => c.action === "comment")!;
    expect(call).toMatchObject({
      name: "Dana",
      body: "Can the headline be bigger here?",
      slide: 0,
    });
    expect(Number(call.pin_x)).toBeCloseTo(25, 0);
    expect(Number(call.pin_y)).toBeCloseTo(50, 0);
    expect(call.website).toBe("");

    // Round B2: "Approve Instagram" is for the tab on screen; "or approve all 2 platforms at once" does both.
    await expect(first.getByRole("button", { name: "Approve Instagram" })).toBeVisible();
    await first.getByRole("button", { name: "approve all 2 platforms at once" }).click();
    await expect(client.getByText("Every platform approved. On to the next one.")).toBeVisible();
    if (isWide(client)) {
      await expect(
        client
          .getByRole("navigation", { name: "Posts" })
          .getByRole("button", { name: /Hunger was never the problem/ }),
      ).toContainText("Approved");
      await expect(
        client.getByRole("navigation", { name: "Posts" }).locator("[aria-current]"),
      ).toContainText("Small steps");
      await expect(client.getByRole("progressbar", { name: "Approved" })).toHaveAttribute(
        "aria-valuenow",
        "1",
      );
    } else {
      await expect(
        first.getByRole("button", { name: "Instagram approved", exact: true }),
      ).toBeDisabled();
      await expect(client.getByRole("region", { name: "Small steps" })).toBeInViewport();
    }
    expect(versionsOf(db.posts[0]).map((v) => [v.platform, v.status, v.decided_by_name])).toEqual([
      ["instagram", "approved", "Dana"],
      ["facebook", "approved", "Dana"],
    ]);

    // Asking for changes on the next one is for its Instagram, with the note; then on to its Facebook. No second
    // name prompt.
    const second = postArea(client, "Small steps");
    await second.getByLabel("Leave a comment").fill("Swap the photo for a warmer one");
    await second.getByRole("button", { name: "Ask for changes" }).click();
    await expect(client.getByText("Changes asked on Instagram. On to Facebook.")).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(second.getByRole("radio", { name: "Facebook, to review" })).toBeChecked();
    await expect(second.getByRole("radio", { name: "Instagram, changes asked" })).toBeVisible();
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

    // Opening it shows the pinned comment, marks it seen; the team replies and resolves it.
    await page.getByRole("link", { name: "Hunger was never the problem" }).click();
    const feedback = page.getByRole("region", { name: "Notes" });
    await expect(feedback.getByTestId("client-status")).toHaveText("Approved");
    // One decision per platform.
    const decisions = feedback.getByTestId("version-decision");
    await expect(decisions).toHaveCount(2);
    await expect(decisions.nth(0)).toContainText(/Instagram\s*Approved by Dana/);
    await expect(decisions.nth(1)).toContainText(/Facebook\s*Approved by Dana/);
    // Round D: the client's pin is on the phone; the rail numbers its note.
    await expect(
      page
        .getByRole("region", { name: "Preview" })
        .getByRole("button", { name: "Pin 1", exact: true }),
    ).toBeVisible();
    await expect(feedback.getByRole("button", { name: "Show pin 1" })).toBeVisible();
    await expect(feedback.getByTestId("comment")).toContainText("Can the headline be bigger here?");
    await expect.poll(() => db.reads.map((r) => r.post_id)).toContain("p-1");

    await feedback.getByLabel("Reply to the client").fill("Yes, we'll make it bigger.");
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
    const again = postArea(client, "Hunger was never the problem");
    if (isWide(client))
      await client
        .getByRole("navigation", { name: "Posts" })
        .getByRole("button", { name: /Hunger was never the problem/ })
        .click();
    await expect(again.getByTestId("comment")).toContainText("Yes, we'll make it bigger.");
    await expect(again.getByRole("button", { name: "Resolved (1)" })).toBeVisible();
    await expect(again.getByRole("list", { name: "Resolved comments" })).toBeHidden();
    await expect(again.getByRole("button", { name: "Pin 1", exact: true })).toHaveCount(0);
    await again.getByRole("button", { name: "Resolved (1)" }).click();
    await expect(again.getByRole("list", { name: "Resolved comments" })).toContainText(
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
    const first = postArea(client, "Hunger was never the problem");
    await first.getByRole("radio", { name: "Facebook, to review" }).click();
    await expect(first.getByRole("button", { name: "Approve Facebook" })).toBeVisible();
    if (isWide(client))
      await expect(first.getByRole("heading", { name: /Feedback · Facebook/ })).toBeVisible();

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

  // Round B2 (Figma 23e): a profile setup item, on the platform's page; approving it says which part.
  test("a LinkedIn banner: the page view, then Approve the banner", async ({ browser }, info) => {
    const db = freshDb();
    db.posts.push({
      id: "p-4",
      client_id: CLIENT,
      review_link_id: "link-4",
      title: null,
      caption: "",
      media: [{ path: `${CLIENT}/p-4/blue.png`, type: "image", width: 1128, height: 191 }],
      goes_live_at: null,
      status: "in_review",
      sent_at: SENT_AT,
      kind: "profile",
      profile_part: "banner",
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
    if (isWide(client))
      await client
        .getByRole("navigation", { name: "Posts" })
        .getByRole("button", { name: /LinkedIn banner/ })
        .click();
    const item = postArea(client, "LinkedIn banner");
    await expect(item.getByText("Profile setup · LinkedIn").first()).toBeVisible();
    await expect(item.getByTestId("new-part")).toBeVisible();
    // One platform: no tabs, no "approve all".
    await expect(item.getByRole("radio", { name: /LinkedIn,/ })).toHaveCount(0);
    await expect(item.getByRole("button", { name: /approve all/ })).toHaveCount(0);
    await expect(item.getByRole("button", { name: "Approve the banner" })).toBeVisible();
    if (isWide(client)) {
      await expect(item.getByRole("radio", { name: "Desktop" })).toBeChecked();
      await expect(client).toHaveScreenshot("client-profile.png");
      await item.getByRole("radio", { name: "Phone" }).click();
      await expect(item.getByRole("figure", { name: "LinkedIn page, on a phone" })).toBeVisible();
    } else {
      await item.scrollIntoViewIfNeeded();
      await noSidewaysScroll(client);
      if (isPhone(client)) await tapTargetsOk(client);
      await expect(item).toHaveScreenshot("client-profile.png");
    }

    await item.getByRole("button", { name: "Approve the banner" }).click();
    const dialog = client.getByRole("dialog", { name: "What’s your name?" });
    await dialog.getByLabel("Your name").fill("Dana");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await expect(client.getByText("Approved. On to the next one.")).toBeVisible();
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
    for (const token of ["R".repeat(43), "E".repeat(43), "U".repeat(43)]) {
      await openAsClient(client, token);
      await expect(client.getByRole("heading", { name: "This link has ended" })).toBeVisible();
      await expect(client.getByRole("button", { name: /Approve/ })).toHaveCount(0);
    }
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
      client.getByRole("heading", { level: 1, name: /^OBU · Week 4( for OBU Health)?$/ }),
    ).toBeAttached();
    await expect(
      client.locator("main").getByText("OBU · Week 4", { exact: true }).last(),
    ).toBeVisible();
    await expect(client.getByText("Private link · valid until")).toBeVisible();
    await expect(client.getByText("Still a draft")).toHaveCount(0);
    await expect(client.getByRole("button", { name: /Approve/ })).toHaveCount(0);
    await expect(client.getByText(/approved/)).toHaveCount(0);
    await noSidewaysScroll(client);
    await expect(client).toHaveScreenshot("client-empty.png");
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
    await expect(page.getByTestId("round-pill")).toHaveText("Round 1 · Internal");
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
    await expect(page.getByText("Round 2 started. Link and message copied.")).toBeVisible();
    expect(db.sends).toEqual([{ p_link: "link-4", p_message: message }]);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
      new RegExp(`^${message.replace(/[.?]/g, "\\$&")}\\n\\nhttp.*/r/${TOKEN}$`),
    );
    await expect(page.getByTestId("round-pill")).toHaveText("Round 2 · With the client");
    await expect(page.getByRole("button", { name: "Copy link", exact: true })).toBeVisible();
    await expect(page.getByTestId("not-sent")).toHaveCount(0);
    await expect(card(page, "Small steps").getByTestId("card-status")).toHaveText("To review");

    // The client: the two posts, and none of the internal notes, in the page or in the answer.
    const after = await loadAnswer(client, () => client.reload());
    expect(after.posts.map((p) => p.id)).toEqual(["p-1", "p-2"]);
    expect(after.posts.flatMap((p) => p.comments)).toEqual([]);
    expect(JSON.stringify(after)).not.toContain("headline too long");
    await client.locator("h1").first().waitFor();
    await expect(client.getByText("Small steps").first()).toBeVisible();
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

    const area = postArea(client, "Hunger was never the problem");
    if (isWide(client)) await area.getByRole("radio", { name: "Post" }).click();
    await expect(area.getByTestId("comment")).toHaveCount(1);
    await expect(area.getByTestId("comment")).toContainText("Remove this line");
    await expect(area.getByRole("button", { name: "Box 1", exact: true })).toBeVisible();
    await expect(area.getByTestId("note-box")).toHaveCount(1);
    await expect(client.getByText("wait for legal")).toHaveCount(0);
    await expect(client.getByText("check the claim")).toHaveCount(0);
    await area.getByRole("button", { name: "Earlier rounds (1)" }).click();
    const earlier = area.getByRole("region", { name: "Round 2" });
    await expect(earlier).toContainText("Could the logo be smaller?");
    await expect(earlier.getByTestId("reply")).toContainText("Done, it’s smaller now.");
    await expect(earlier.getByRole("button", { name: /Resolve|Reopen/ })).toHaveCount(0);
    await noSidewaysScroll(client);
    await expect(client).toHaveScreenshot("client-rounds.png");

    // 24c: the team's rail. Round 3 first; earlier rounds collapsed with what's in them.
    await ready(page, "/review/link-4/p-1");
    const rail = page.getByRole("region", { name: "Notes" });
    await expect(page.getByTestId("round-pill")).toHaveText("Round 3 · With the client");
    await expect(rail.getByTestId("open-notes")).toHaveText("2 open");
    await expect(rail.getByTestId("note-group").first()).toContainText(/client · round 3/i);
    await expect(rail.getByRole("button", { name: /client · round 2/i })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expect(
      rail.getByRole("button", {
        name: /internal · round 1\s*Ryan · 1 resolved · hidden from client/i,
      }),
    ).toBeVisible();
    const n4 = rail.getByTestId("comment").filter({ hasText: "Remove this line" });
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
    await expect(area.getByTestId("reply")).toContainText("We’ll take it out.");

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
    await expect(area.getByText("No comments in this round yet.")).toBeVisible();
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
    await expect(page.getByTestId("round-pill")).toHaveText("Round 2 · With the client");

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
    await page.getByRole("button", { name: "Send again · starts Round 3" }).click();
    const dialog = page.getByRole("dialog", { name: "Send OBU · Week 4 to Doug again?" });
    await expect(dialog).toContainText("with the notes from earlier rounds");
    await dialog.getByRole("button", { name: "Just copy the link" }).click();
    await expect(page.getByText("Round 3 started. Link copied.")).toBeVisible();
    expect(db.sends).toEqual([{ p_link: "link-4", p_message: "" }]);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
      new RegExp(`^http.*/r/${TOKEN}$`),
    );
    await expect(page.getByTestId("round-pill")).toHaveText("Round 3 · With the client");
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
    await expect(pop.getByRole("textbox", { name: "New note" })).toBeFocused();
    await pop.getByRole("textbox", { name: "New note" }).fill("Can the bowl be a bit brighter?");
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
    await expect(rail.getByTestId("comment")).toContainText(
      phone ? "Pin · slide 1 · Feed" : "Box · slide 1 · Feed",
    );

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
      await pop.getByRole("textbox", { name: "New note" }).fill("A pin from the keyboard");
      await pop.getByRole("button", { name: "Add note" }).click();
      await expect.poll(() => db.comments.length).toBe(2);
      expect(db.comments[1]).toMatchObject({ pin_x: 54, pin_y: 48, box_w: null, view: "opened" });
    }

    // The client draws one too (a pin on phones); it's saved with its platform, view and box.
    const client = await clientPage(browser, info, db);
    await openAsClient(client);
    const first = postArea(client, "Hunger was never the problem");
    if (isWide(client)) await first.getByRole("radio", { name: "Post" }).click();
    // The team's hidden note isn't there.
    await expect(client.getByText("Can the bowl be a bit brighter?")).toHaveCount(0);
    const cm = first.getByRole("button", { name: "Leave a note on the post" });
    await cm.scrollIntoViewIfNeeded();
    const cb = (await cm.boundingBox())!;
    if (phone) await cm.tap({ position: { x: cb.width * 0.6, y: cb.height * 0.6 } });
    else {
      await client.mouse.move(cb.x + cb.width * 0.6, cb.y + cb.height * 0.6);
      await client.mouse.down();
      await client.mouse.move(cb.x + cb.width * 0.9, cb.y + cb.height * 0.8, { steps: 6 });
      await client.mouse.up();
    }
    await expect(first.getByText(phone ? "Pinned on the post" : "Box on the post")).toBeVisible();
    await first.getByLabel("Leave a comment").fill("Brighter, please");
    await first.getByRole("button", { name: "Send comment" }).click();
    const ask = client.getByRole("dialog", { name: "What’s your name?" });
    await ask.getByLabel("Your name").fill("Doug");
    await ask.getByRole("button", { name: "Continue" }).click();
    await expect.poll(() => db.comments.length).toBe(phone ? 2 : 3);
    const fromClient = db.comments.at(-1)!;
    expect(fromClient).toMatchObject({
      body: "Brighter, please",
      platform: "instagram",
      view: "post",
      round_id: "link-4:r2",
    });
    if (phone) expect(fromClient.box_w).toBeNull();
    else expect(Number(fromClient.box_w)).toBeCloseTo(30, 0);
    // Numbered after the team's keyboard pin (shown: not hidden) on desktop and tablet.
    await expect(
      first.getByRole("button", { name: phone ? "Pin 1" : "Box 2", exact: true }),
    ).toBeVisible();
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
