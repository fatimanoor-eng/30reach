import { type BrowserContext, expect, type Page } from "@playwright/test";

/*
 * Shared Playwright helpers. Nothing here talks to the real Supabase project:
 * stubSupabase() answers auth + profile requests locally, signInAs() plants a fake session
 * in localStorage (key "30reach-auth", see src/lib/supabase.ts) before the app loads.
 */

/** App pages live under the client (Slice 17b): "/calendar?date=…" → "/c/obu-health/calendar?date=…".
 *  Going there directly skips the last-client redirect (covered in clients.spec.ts). Other paths
 *  (sign-in, welcome, /c/…) are left as they are. */
export function appUrl(path: string, slug = "obu-health"): string {
  return /^\/(overview|instagram|tiktok|linkedin|facebook|competitors|calendar|ideas|brand|studio|review|community|settings|client-settings|usage|more|notifications|dev)\b/.test(
    path,
  )
    ? `/c/${slug}${path}`
    : path;
}

export async function ready(page: Page, path: string) {
  await page.goto(appUrl(path));
  await page.locator("h1").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}

export async function noSidewaysScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll - client, "page scrolls sideways").toBe(0);
  // On phones an over-wide element widens the whole layout (scroll = client = 457 px on a 390 px
  // screen), which the first check can't see: compare with the screen width too.
  const screen = page.viewportSize()?.width;
  if (screen)
    expect(scroll, `page is wider than the ${screen} px screen`).toBeLessThanOrEqual(screen);
}

/** Every visible interactive element on mobile must be at least 44 × 44 px. */
export async function tapTargetsOk(page: Page) {
  const small = await page.evaluate(() => {
    const els = document.querySelectorAll<HTMLElement>(
      'a[href], button, [role="radio"], [tabindex="0"]',
    );
    return [...els]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        // Ignore visually hidden elements (e.g. the skip link until it's focused).
        const srOnly = s.clipPath !== "none" || s.clip.startsWith("rect");
        const visible = r.width > 1 && r.height > 1 && s.visibility !== "hidden" && !srOnly;
        // Half a pixel of slack: layout rounding can measure a 44 px target as 43.99 (27 Nov: this showed
        // as "44×44 too small" and made tests flaky).
        return visible && (r.width < 43.5 || r.height < 43.5);
      })
      .map((el) => {
        const r = el.getBoundingClientRect();
        return `${el.tagName} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.width)}×${Math.round(r.height)}`;
      });
  });
  expect(small, "tap targets smaller than 44 px").toEqual([]);
}

export async function stubSupabase(
  page: Page,
  profile: { role: "admin" | "member"; full_name: string } = {
    role: "admin",
    full_name: "Fatima Noor",
  },
) {
  await page.route("**/auth/v1/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" }),
  );
  // Credits Edge Function: fixed reading so screenshots don't depend on the real balance.
  await page.route("**/functions/v1/credits**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        remaining: 588,
        plan: 1000,
        periodStart: "2026-11-01T00:00:00Z",
        resetsAt: "2026-12-01T12:00:00Z",
        updatedAt: "2026-11-17T14:02:00Z",
        stale: false,
      }),
    }),
  );
  // Client + "no running pull" by default (tests can override: the last registered route wins).
  const ok = (body: unknown) => ({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
  await stubClients(page, [OBU]);
  // OBU's platforms (Slice 17b: client_platforms decides what's tracked; 17c shows them in settings).
  await page.route("**/rest/v1/client_platforms**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill(ok(OBU_PLATFORMS))
      : route.fulfill({ status: 201, body: "" }),
  );
  await page.route("**/rest/v1/rpc/set_last_client", (route) =>
    route.fulfill({ status: 204, body: "" }),
  );
  // Access check on app open (is_team() also checks the "removed" flag, Slice 12).
  await page.route("**/rest/v1/rpc/is_team", (route) => route.fulfill(ok(true)));
  // Duplicate clients (4 Dec 2026): the database's "who uses this website" check; free unless a test says.
  await page.route("**/rest/v1/rpc/client_for_site", (route) => route.fulfill(ok([])));
  // Settings (Slice 12) defaults: just the signed-in person, fixed sizes, no Groq reading yet.
  // settings.spec.ts registers its own (the last registered route wins).
  await page.route("**/rest/v1/rpc/team_members", (route) =>
    route.fulfill(
      ok([
        {
          id: "00000000-0000-4000-8000-000000000001",
          email: "fatima.noor@breakthirty.com",
          full_name: profile.full_name,
          role: profile.role,
          disabled_at: null,
          last_sign_in_at: null, // "Signed in …" depends on today; settings.spec.ts fixes the clock
          created_at: "2026-11-01T00:00:00Z",
        },
      ]),
    ),
  );
  await page.route("**/rest/v1/rpc/usage_sizes", (route) =>
    route.fulfill(ok({ database_bytes: 42 * 1024 * 1024, storage_bytes: { "post-thumbs": 0 } })),
  );
  await page.route("**/rest/v1/usage_meters**", (route) => route.fulfill(ok(null)));
  // Idea count for "Delete all ideas" (HEAD …?count=exact): an empty board unless a spec says
  // otherwise. Content-Range has to be exposed for the browser to read it cross-origin.
  await page.route("**/rest/v1/ideas**", (route) =>
    route.request().method() === "HEAD"
      ? route.fulfill({
          status: 200,
          headers: {
            "content-range": "*/0",
            "access-control-expose-headers": "Content-Range",
            "access-control-allow-origin": "*",
          },
          body: "",
        })
      : route.fallback(),
  );
  await page.route("**/rest/v1/pulls**", (route) => route.fulfill(ok(null)));
  await page.route("**/rest/v1/competitors**", (route) =>
    route.fulfill(
      ok(
        [
          ["c-found", "Found", "Fo"],
          ["c-hers", "Hers", "He"],
          ["c-hims", "Hims", "Hi"],
          ["c-lifemd", "LifeMD", "LM"],
          ["c-ro", "Ro", "Ro"],
          ["c-ww", "WeightWatchers", "WW"],
        ].map(([id, name, initials]) => ({
          id,
          name,
          initials,
          // Accounts decide which platforms the switch / sidebar show (Slice 16b): IG, TikTok, LinkedIn.
          instagram_handle: id.replace("c-", ""),
          tiktok_handle: id.replace("c-", ""),
          linkedin_url: id === "c-hims" ? "https://www.linkedin.com/company/hims-&-hers/" : null,
          facebook_url: null,
        })),
      ),
    ),
  );
  await page.route("**/rest/v1/pull_tasks**", (route) => route.fulfill(ok([])));
  // Round F: the Review profile grid reads approved versions; none unless a spec serves them.
  await page.route("**/rest/v1/review_versions**", (route) =>
    route.request().method() === "GET" ? route.fulfill(ok([])) : route.fallback(),
  );
  // No posts unless a spec serves them: never let a dashboard query reach the real project (it answered
  // 401 at an unpredictable speed and delayed "Pull complete" past its timeout).
  await page.route("**/rest/v1/posts**", (route) => route.fulfill(ok([])));
  // No saved ideas by default (ideas.spec.ts has its own table).
  await page.route("**/rest/v1/ideas**", (route) => route.fulfill(ok([])));
  // Notifications N1: none by default (notifications.spec.ts serves its own), and Realtime's socket is
  // answered here so it never reaches the real project.
  await page.route("**/rest/v1/notifications**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill(ok([]))
      : route.fulfill({ status: 204, body: "" }),
  );
  await page.routeWebSocket(/\/realtime\/v1\//, () => {});
  // Brand (B1): not set up, no photos or logos (brand.spec.ts serves its own). Google Fonts never loads in
  // tests: an empty stylesheet, so brand previews use the fallback font and screenshots stay stable.
  await page.route("**/rest/v1/brands**", (route) => route.fulfill(ok([])));
  await page.route("**/rest/v1/brand_assets**", (route) => route.fulfill(ok([])));
  await page.route("https://fonts.googleapis.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/css", body: "" }),
  );
  // Settings → Notifications: no row yet (everything on); saves succeed (notification-settings.spec.ts).
  await page.route("**/rest/v1/notification_settings**", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 201, body: "" })
      : route.fulfill(ok([])),
  );
  // N2 / N3: no card comments or review requests unless a spec serves them.
  await page.route("**/rest/v1/card_comments**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill(ok([]))
      : route.fulfill({ status: 201, body: "" }),
  );
  await page.route("**/rest/v1/card_reviews**", (route) => route.fulfill(ok([])));
  // Studio S2: no posts made yet (studio.spec.ts serves its own).
  await page.route("**/rest/v1/visuals**", (route) => route.fulfill(ok([])));
  await page.route("**/rest/v1/visual_versions**", (route) => route.fulfill(ok([])));
  // S4 + review flow (3 Dec): nobody asked, no comments on posts (studio.spec.ts serves its own).
  await page.route("**/rest/v1/visual_reviews**", (route) => route.fulfill(ok([])));
  await page.route("**/rest/v1/visual_comments**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill(ok([]))
      : route.fulfill({ status: 201, body: "" }),
  );
  // Design with Blip (2 Dec): no chats yet; no scenes made today (studio.spec.ts serves its own).
  await page.route("**/rest/v1/studio_chats**", (route) => route.fulfill(ok([])));
  await page.route("**/rest/v1/studio_messages**", (route) => route.fulfill(ok([])));
  await page.route("**/rest/v1/usage_events**", (route) => route.fulfill(ok([])));
  await page.route("**/rest/v1/profiles**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([profile]),
    }),
  );
}

export type TestClient = {
  id: string;
  slug: string;
  name: string;
  initials: string | null;
  brand_color: string | null;
  is_demo: boolean;
  archived_at: string | null;
  /** Slice 17c (Client settings) — optional in specs, filled in by stubClients. */
  archived_by?: string | null;
  logo_path?: string | null;
  website?: string | null;
  description?: string | null;
  industry?: string | null;
  audience?: string | null;
  country?: string;
  language?: string;
  regulated?: string[];
  audience_is_kids?: boolean;
  health_months?: boolean;
  content_rules?: unknown[];
  /** Round D: the bio on the Review profile previews. */
  bio?: string | null;
};
export const OBU: TestClient = {
  id: "client-1",
  slug: "obu-health",
  name: "OBU Health",
  initials: "OB",
  brand_color: null,
  is_demo: false,
  archived_at: null,
  website: "https://www.obuhealth.com",
  description:
    "Prescription weight loss, GLP-1, NAD+ and peptide treatments online, with US board-certified doctors.",
  industry: "Telehealth · weight loss and wellness",
  regulated: ["health", "medical claims", "weight loss", "pharma"],
  health_months: true,
  content_rules: [
    {
      id: "obu-1",
      source: "blip",
      rule: "No before / after photos or guaranteed weight loss",
      why: "Weight-loss results must be typical and backed up.",
      quote: "Clinically backed GLP-1 for appetite control and sustainable weight loss.",
    },
    {
      id: "obu-2",
      source: "blip",
      rule: "Don’t imply treatment without a doctor’s review",
      why: "Prescriptions follow a licensed provider’s assessment.",
      quote: "US board-certified doctors",
    },
  ],
};

const DETAIL_DEFAULTS = {
  archived_by: null,
  // Short names already suggested (27 Nov backfill): specs that test it set null.
  names_suggested_at: "2026-11-27T00:00:00Z",
  short_name: null,
  aliases: [],
  logo_path: null,
  website: null,
  description: null,
  industry: null,
  audience: null,
  country: "US",
  language: "en",
  regulated: [],
  audience_is_kids: false,
  health_months: false,
  content_rules: [],
  bio: null,
};

/** OBU's platforms as the 17a migration left them (website links always on; LinkedIn / Facebook team). */
export const OBU_PLATFORMS = [
  ["instagram", "website", "obuhealth"],
  ["tiktok", "website", "obuhealth"],
  ["linkedin", "team", null],
  ["facebook", "team", null],
  ["x", "website", "obuhealth"],
  ["pinterest", "website", null],
  ["youtube", "website", "obuhealth"],
].map(([platform, source, handle]) => ({
  platform,
  state: "on",
  source,
  account_handle: handle,
  account_url: platform === "pinterest" ? "https://www.pinterest.com/obuhealth" : null,
}));

/**
 * The clients table (Slice 17b): the list for the switcher / redirects, or one client by `slug=eq.…` /
 * `id=eq.…` (unknown → empty). `.single()` reads (Accept: vnd.pgrst.object) get the object itself.
 * Writes (PATCH / POST) answer 204 / the row; specs that check them register their own route. The last
 * registered route wins, so specs can call it again with more clients.
 */
export async function stubClients(page: Page, clients: TestClient[]) {
  const full = clients.map((c) => ({ ...DETAIL_DEFAULTS, ...c }));
  await page.route("**/rest/v1/clients**", (route) => {
    const req = route.request();
    if (req.method() !== "GET" && req.method() !== "HEAD") {
      return route.fulfill({ status: 204, body: "" });
    }
    const params = new URL(req.url()).searchParams;
    const slug = params.get("slug");
    const id = params.get("id");
    const list = full.filter(
      (c) => (!slug || `eq.${c.slug}` === slug) && (!id || `eq.${c.id}` === id),
    );
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    if (single && list.length !== 1) {
      return route.fulfill({
        status: 406,
        contentType: "application/json",
        body: JSON.stringify({ code: "PGRST116", message: "not one row" }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(single ? list[0] : list),
    });
  });
}

const b64url = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** Plant a (fake, unsigned) Supabase session so the app starts signed in. */
export async function signInAs(
  page: Page,
  {
    email = "fatima.noor@breakthirty.com",
    name = "Fatima Noor",
    fresh = false,
    lastClient = "obu-health",
  }: {
    email?: string;
    name?: string;
    fresh?: boolean;
    /**
     * This browser's last client (Slice 17h: without one, "/" and client-less links show "Pick a client").
     * Default: a returning user of OBU Health. Set once (a later switch in the test isn't overwritten);
     * null = a first visit.
     */
    lastClient?: string | null;
  } = {},
) {
  const exp = Math.floor(Date.now() / 1000) + 24 * 3600;
  const user = {
    id: "00000000-0000-4000-8000-000000000001",
    aud: "authenticated",
    role: "authenticated",
    email,
    app_metadata: { provider: "google" },
    user_metadata: { full_name: name, name },
    created_at: "2026-11-17T00:00:00Z",
  };
  const accessToken = [
    b64url({ alg: "HS256", typ: "JWT" }),
    b64url({ sub: user.id, email, role: "authenticated", aud: "authenticated", exp }),
    "test",
  ].join(".");
  const session = {
    access_token: accessToken,
    refresh_token: "test-refresh-token",
    token_type: "bearer",
    expires_in: 24 * 3600,
    expires_at: exp,
    user,
  };
  await page.addInitScript(
    ([value, isFresh, last]) => {
      localStorage.setItem("30reach-auth", value as string);
      if (isFresh) sessionStorage.setItem("30reach:fresh-sign-in", "1");
      if (last && !localStorage.getItem("30reach:last-client"))
        localStorage.setItem("30reach:last-client", last as string);
    },
    [JSON.stringify(session), fresh, lastClient] as const,
  );
}

/**
 * Switch platform the way each size does it (Slice 16b): phones open the "Platform" chip's bottom sheet
 * and tap a row; tablet / desktop click the segmented switch (icon-only on tablet, named by aria-label).
 */
export async function pickPlatform(page: Page, name: string, mobile: boolean) {
  if (mobile) {
    await page
      .getByRole("button", { name: /^Platform: / })
      .filter({ visible: true })
      .click();
    const sheet = page.getByRole("dialog", { name: "Platform" });
    await sheet.getByRole("button", { name, exact: true }).click();
    await expect(sheet).toBeHidden();
  } else {
    await page.getByRole("radio", { name, exact: true }).filter({ visible: true }).click();
  }
}

/** The platform the page's switch shows as current, at any size. */
export function currentPlatform(page: Page, name: string, mobile: boolean) {
  return mobile
    ? page.getByRole("button", { name: `Platform: ${name}. Change platform` })
    : page.getByRole("radio", { name, exact: true, checked: true }).filter({ visible: true });
}

// ───────────────────────────────────────────── Review v2, Round B1 (14 Dec 2026): versions

type Row = Record<string, unknown>;
const STATUS_IN: Record<string, string> = { waiting: "to_review" };
/** Round C: when fixture posts in review were sent to the client. */
export const SENT_AT = "2026-12-09T12:00:00Z";

/**
 * A Review post fixture written the readable way (platforms, formats, captions, poll, thread, link, client_status,
 * decided_*, changed_after_approval, and `own_media: { x: [...] }` for versions with their own media) as the
 * database stores it now: the post and a version per platform. Every version carries the post's decision.
 */
export function storedPost(row: Row): Row {
  if (Array.isArray(row.versions)) return row;
  const {
    platforms = [],
    formats = {},
    captions = {},
    poll = null,
    thread = [],
    link = null,
    client_status = "waiting",
    decided_by_name = null,
    decided_at = null,
    changed_after_approval = false,
    own_media = {},
    ...post
  } = row as Row & {
    platforms?: string[];
    formats?: Record<string, string>;
    captions?: Record<string, string>;
    own_media?: Record<string, unknown[]>;
  };
  return {
    kind: "post",
    ...post,
    // Round C: a post in review was sent (the client sees it) unless the fixture says otherwise.
    sent_at:
      post.sent_at !== undefined ? post.sent_at : post.status === "in_review" ? SENT_AT : null,
    versions: (platforms as string[]).map((p, position) => ({
      platform: p,
      format: (formats as Record<string, string>)[p] ?? "post",
      caption: (captions as Record<string, string>)[p] ?? null,
      media: (own_media as Record<string, unknown[]>)[p] ?? null,
      poll: p === "x" || p === "linkedin" ? poll : null,
      thread: p === "x" ? thread : [],
      link: (formats as Record<string, string>)[p] === "link" ? link : null,
      status: STATUS_IN[client_status as string] ?? client_status,
      decided_by_name,
      decided_at,
      changed_after_approval,
      position,
      updated_at: post.updated_at ?? "2026-12-09T12:00:00Z",
    })),
  };
}

/** What the editor sent to save_review_post, written the readable way (for the stubs and the assertions). */
export function savedFromRpc(body: { p_post: Row; p_versions: Row[] }): Row & { versions: Row[] } {
  const v = body.p_versions;
  const by = (key: string) =>
    Object.fromEntries(v.filter((x) => x[key] !== null).map((x) => [x.platform, x[key]]));
  return {
    ...body.p_post,
    platforms: v.map((x) => x.platform),
    formats: by("format"),
    captions: by("caption"),
    own_media: by("media"),
    poll: v.find((x) => x.poll)?.poll ?? null,
    thread: v.find((x) => x.platform === "x")?.thread ?? [],
    link: v.find((x) => x.link)?.link ?? null,
    versions: v,
  };
}

// ───────────────────────────────────────────── Review v2, Round C (15 Dec 2026): rounds

/**
 * A link fixture as stored: `round` (default 2, with the client, so older tests keep their Copy link) becomes
 * current_round_id `{id}:r{n}`. Round 1 is internal, the rest are client rounds (roundsOf).
 */
export function storedLink(row: Row): Row {
  const { round = 2, ...link } = row as Row & { round?: number };
  return { ...link, current_round_id: link.current_round_id ?? `${link.id}:r${round}` };
}

/** The rounds of these links, up to each one's current round. */
export function roundsOf(links: readonly Row[]): Row[] {
  return links.flatMap((raw) => {
    const l = storedLink(raw);
    const n = Number(String(l.current_round_id).split(":r").pop());
    return Array.from({ length: n }, (_, i) => ({
      id: `${l.id}:r${i + 1}`,
      link_id: l.id,
      client_id: l.client_id ?? null,
      number: i + 1,
      kind: i === 0 ? "internal" : "client",
      message: null,
      started_by: null,
      started_at: new Date(Date.parse(SENT_AT) + i * 3_600_000).toISOString(),
    }));
  });
}

/** review_rounds, worked out from the links as they are now. */
export async function stubRounds(page: Page | BrowserContext, links: () => readonly Row[]) {
  await page.route("**/rest/v1/review_rounds**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(roundsOf(links())),
    }),
  );
}
