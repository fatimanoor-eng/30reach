import { describe, expect, it } from "vitest";
import type { Competitor } from "../../lib/useCompetitors";
import { type BrandRef, leaderboard, type OverviewPost } from "./metrics";
import {
  brandRefs,
  hasOwnAccounts,
  ordinal,
  phoneRows,
  rivalPosts,
  selfOf,
  youSummary,
} from "./self-audit";

const brands: BrandRef[] = [
  { id: "me", name: "OBU", initials: "OB", isSelf: true },
  { id: "hims", name: "Hims", initials: "HI" },
  { id: "ro", name: "Ro", initials: "RO" },
];
const post = (competitor_id: string, likes: number): OverviewPost => ({
  id: `${competitor_id}-${likes}`,
  competitor_id,
  platform: "instagram",
  external_id: `${competitor_id}-${likes}`,
  url: "https://instagram.com/p/x",
  posted_at: "2026-11-15T12:00:00Z",
  format: "image",
  caption: null,
  hashtags: null,
  likes,
  comments: 0,
  views: null,
  shares: null,
  counts_hidden: false,
  thumbnail_path: null,
});

describe("self-audit: You among the competitors (06e–06f)", () => {
  it("marks the client's own row and keeps short names", () => {
    const rows = [
      { id: "me", name: "OBU Health", short_name: "OBU", initials: "OB", is_self: true },
      { id: "hims", name: "Hims & Hers", short_name: null, initials: "HI" },
    ] as Competitor[];
    expect(brandRefs(rows)).toEqual([
      {
        id: "me",
        name: "OBU",
        fullName: "OBU Health",
        initials: "OB",
        logo_path: undefined,
        isSelf: true,
      },
      {
        id: "hims",
        name: "Hims & Hers",
        fullName: "Hims & Hers",
        initials: "HI",
        logo_path: undefined,
      },
    ]);
    expect(selfOf(brandRefs(rows))?.id).toBe("me");
    expect(selfOf(brands.slice(1))).toBeNull();
  });

  it("leaves your posts out of what's working for competitors, unless you're picked", () => {
    const posts = [post("me", 10), post("hims", 20), post("ro", 30)];
    expect(rivalPosts(posts, brands).map((p) => p.competitor_id)).toEqual(["hims", "ro"]);
    expect(rivalPosts(posts, brands, ["me", "hims"])).toHaveLength(3);
    expect(rivalPosts(posts, brands.slice(1))).toHaveLength(3);
  });

  it("You sit in your real place, with the summary line", () => {
    const posts = [post("me", 50), post("hims", 90), post("ro", 10)];
    const rows = leaderboard(posts, brands, { platform: "instagram" });
    expect(rows.map((r) => r.brand.id)).toEqual(["hims", "me", "ro"]);
    expect(youSummary(rows, "engagement", false)).toEqual({
      long: "You’re 2nd of 3 on typical engagement",
      short: "2nd of 3 on typical eng.",
    });
    expect(youSummary(rows, "rate", false)?.long).toBe(
      "You’re 2nd of 3 on typical engagement rate",
    );
    expect(youSummary(rows, "rate", false)?.short).toBe("2nd of 3 on eng. rate");
    expect(youSummary(rows, "engagement", true)?.long).toBe(
      "You’re 2nd of 3 on engagement vs. average",
    );
  });

  it("says so when you have no posts in range, and nothing when you're not on the board", () => {
    const rows = leaderboard([post("hims", 90)], brands, { platform: "instagram" });
    expect(youSummary(rows, "engagement", false)?.long).toBe("No posts from you in this range");
    expect(youSummary(leaderboard([], brands.slice(1)), "engagement", false)).toBeNull();
  });

  it("phones show the first rows, plus You in its real place", () => {
    const many: BrandRef[] = [
      ...["a", "b", "c", "d", "e"].map((id) => ({ id, name: id, initials: id })),
      { id: "me", name: "OBU", initials: "OB", isSelf: true },
    ];
    const rows = leaderboard(
      many.map((b, i) => post(b.id, 100 - i)),
      many,
      { platform: "instagram" },
    );
    expect(phoneRows(rows, 4, false).map((r) => `${r.rank}${r.brand.id}`)).toEqual([
      "1a",
      "2b",
      "3c",
      "4d",
      "6me",
    ]);
    expect(phoneRows(rows, 4, true)).toHaveLength(6);
  });

  it("ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
      "101st",
    ]);
  });

  it("has accounts = a tracked, supported platform with a handle or link", () => {
    const r = (platform: string, state: string, h: string | null, u: string | null = null) => ({
      platform,
      state,
      account_handle: h,
      account_url: u,
    });
    expect(hasOwnAccounts([])).toBe(false);
    expect(hasOwnAccounts([r("instagram", "on", null), r("tiktok", "off", "obu")])).toBe(false);
    expect(hasOwnAccounts([r("pinterest", "on", "obu")])).toBe(false);
    expect(hasOwnAccounts([r("linkedin", "on", null, "https://linkedin.com/company/obu")])).toBe(
      true,
    );
  });
});

describe("What's new with You (06e)", () => {
  it("puts your new posts and your move first; competitors' movers and tags leave you out", async () => {
    const { whatsNew } = await import("./metrics");
    const at = (id: string, comp: string, likes: number, tags: string[] = []) => ({
      ...post(comp, likes),
      id,
      external_id: id,
      hashtags: tags,
    });
    const previous = [at("h1", "hims", 90), at("m1", "me", 10), at("r1", "ro", 50)];
    const latest = [
      ...previous,
      at("m2", "me", 200, ["obu"]),
      at("m3", "me", 180),
      at("h2", "hims", 95, ["new"]),
    ];
    const f = { platform: "instagram" as const, days: 30 as const, brandIds: [] };
    const out = whatsNew(
      latest,
      previous,
      f,
      "2026-11-17T20:00:00Z",
      "2026-11-16T20:00:00Z",
      brands,
    );
    // 3 Dec: one line for you, one for the competitors (their new tag never reads as yours).
    expect(out.summary).toEqual([
      "You: 2 new posts, up to #1",
      "Competitors: 1 new post · started using #new",
    ]);
  });
  it("on your first pull: 'First pull', never a move up from last place (Duolingo, 3 Dec)", async () => {
    const { whatsNew } = await import("./metrics");
    const at = (id: string, comp: string, likes: number) => ({
      ...post(comp, likes),
      id,
      external_id: id,
      hashtags: [],
    });
    // You weren't in the previous pull; now you're on top.
    const previous = [at("h1", "hims", 90), at("r1", "ro", 50)];
    const latest = [...previous, at("m1", "me", 500), at("m2", "me", 400)];
    const f = { platform: "instagram" as const, days: 30 as const, brandIds: [] };
    const out = whatsNew(
      latest,
      previous,
      f,
      "2026-11-17T20:00:00Z",
      "2026-11-16T20:00:00Z",
      brands,
    );
    expect(out.firstPull.has("me")).toBe(true);
    expect(out.rankDelta.has("me")).toBe(false);
    expect(out.rankDeltaBy.rate.has("me")).toBe(false);
    expect(out.summary[0]).toBe("You: first pull");
    expect(out.summary[1]).toMatch(/^Competitors: /);
    expect(out.firstPull.has("hims")).toBe(false);
  });
});

describe("What's new after a longer pull (90-day range, 3 Dec)", () => {
  it("a 30-day previous pull: only posts newer than its start are new, and no rank arrows", async () => {
    const { whatsNew } = await import("./metrics");
    const at = (id: string, comp: string, likes: number, postedAt: string) => ({
      ...post(comp, likes),
      id,
      external_id: id,
      posted_at: postedAt,
      hashtags: [],
    });
    // Previous: 30 days from 16 Nov (17 Oct on). Latest: 90 days from 17 Nov, with older posts.
    const previous = [
      at("h1", "hims", 90, "2026-11-01T12:00:00Z"),
      at("m1", "me", 50, "2026-11-02T12:00:00Z"),
    ];
    const latest = [
      ...previous,
      at("h-old", "hims", 900, "2026-09-10T12:00:00Z"), // 70 days back: older than the previous pull read
      at("r-old", "ro", 10, "2026-10-01T12:00:00Z"),
      at("r-new", "ro", 2000, "2026-11-17T08:00:00Z"), // really new
    ];
    const f = { platform: "instagram" as const, days: 90 as const, brandIds: [] };
    const out = whatsNew(
      latest,
      previous,
      f,
      "2026-11-17T20:00:00Z",
      "2026-11-16T20:00:00Z",
      brands,
      {},
      new Map(),
      30,
    );
    expect([...out.newPostIds]).toEqual(["r-new"]);
    expect(out.rankDelta.size).toBe(0);
    expect(out.summary).toContain("Competitors: 1 new post");
  });
});
