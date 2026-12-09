import { describe, expect, it } from "vitest";
import igPage from "./fixtures/community-ig-hashtag.json";
import rdMissing from "./fixtures/community-rd-missing.json";
import rdSearch from "./fixtures/community-rd-search.json";
import rdSub from "./fixtures/community-rd-subreddit.json";
import ttPage from "./fixtures/community-tt-search.json";
import xPage from "./fixtures/community-x-search.json";
import {
  communityRequest,
  communityThumbPath,
  estimateCredits,
  type FoundPost,
  foundVia,
  mergeFoundVia,
  onPlatforms,
  pageNote,
  parseCommunityPage,
  parsePlatforms,
  planTasks,
  platformBreakdown,
  retryRequest,
  runBudget,
  runStatus,
  sortOf,
  type WatchTerm,
  X_QUERY_MAX,
  xNoise,
  xSearchQuery,
} from "./community-logic";

// The spike ran on 8 Dec 2026 around 12:45 UTC.
const NOW = Date.parse("2026-12-08T13:00:00Z");
const term = (
  platform: WatchTerm["platform"],
  kind: WatchTerm["kind"],
  t: string,
  id = t,
): WatchTerm => ({
  id,
  platform,
  kind,
  term: t,
});

describe("planTasks / runBudget", () => {
  it("makes one task per term and one X search for every X term (21b example = 8 credits)", () => {
    const tasks = planTasks(
      [
        term("instagram", "hashtag", "pageantdress"),
        term("x", "search", "custom prom dress"),
        term("instagram", "hashtag", "pageantcoach"),
        term("reddit", "subreddit", "Pageants"),
        term("x", "hashtag", "promdress"),
      ],
      NOW,
    );
    expect(tasks.map((t) => [t.platform, t.terms.map((x) => x.term)])).toEqual([
      ["instagram", ["pageantdress"]],
      ["instagram", ["pageantcoach"]],
      ["reddit", ["Pageants"]],
      ["x", ["custom prom dress", "promdress"]],
    ]);
    expect(runBudget(tasks)).toBe(1 + 1 + 1 + 5);
  });

  it("splits X terms only when one search would be too long", () => {
    const long = Array.from({ length: 8 }, (_, i) =>
      term("x", "search", `a fairly long phrase about prom dresses number ${i}`),
    );
    const tasks = planTasks(long, NOW);
    expect(tasks.length).toBeGreaterThan(1);
    for (const t of tasks)
      expect(xSearchQuery(t.terms, NOW).length).toBeLessThanOrEqual(X_QUERY_MAX);
    expect(tasks.flatMap((t) => t.terms)).toHaveLength(8);
    expect(runBudget(tasks)).toBe(5 * tasks.length);
  });
});

describe("Newest or Top, per term (10 Dec)", () => {
  const one = (p: WatchTerm["platform"], k: WatchTerm["kind"], t: string) =>
    communityRequest({ platform: p, terms: [{ id: "1", kind: k, term: t, sort: "top" }] }, NOW)
      .options;

  it("asks each source for its top posts of the week; Instagram can't sort", () => {
    expect(one("tiktok", "hashtag", "glp1")).toMatchObject({ sort_by: "most-liked" });
    expect(one("reddit", "subreddit", "Semaglutide")).toEqual({
      subreddit: "Semaglutide",
      sort: "top",
      timeframe: "week",
      trim: true,
    });
    expect(one("reddit", "search", "a b")).toMatchObject({ sort: "top", timeframe: "week" });
    expect(one("x", "search", "a b")).toMatchObject({ queryType: "Top" });
    expect(one("instagram", "hashtag", "glp1")).toEqual({
      hashtag: "glp1",
      date_posted: "last-week",
    });
    expect(sortOf({ platform: "instagram", sort: "top" })).toBe("newest");
  });

  it("plans one X search per sort, and the budget counts both", () => {
    const tasks = planTasks(
      [
        { ...term("x", "hashtag", "glp1"), sort: "top" },
        term("x", "search", "first week"),
        { ...term("x", "hashtag", "ozempic"), sort: "top" },
        { ...term("instagram", "hashtag", "glp1"), sort: "top" },
      ],
      NOW,
    );
    expect(tasks.map((t) => [t.platform, t.terms.map((x) => `${x.term}:${x.sort}`)])).toEqual([
      ["instagram", ["glp1:newest"]],
      ["x", ["glp1:top", "ozempic:top"]],
      ["x", ["first week:newest"]],
    ]);
    expect(runBudget(tasks)).toBe(1 + 5 + 5);
    expect(
      estimateCredits([
        { platform: "x", sort: "top" },
        { platform: "x" },
        { platform: "instagram", sort: "top" },
      ]),
    ).toBe(11);
  });
});

describe("communityRequest", () => {
  it("asks each source for the last week", () => {
    const one = (p: WatchTerm["platform"], k: WatchTerm["kind"], t: string) =>
      communityRequest({ platform: p, terms: [{ id: "1", kind: k, term: t }] }, NOW);
    expect(one("instagram", "hashtag", "glp1")).toEqual({
      provider: "scrapecreators",
      capability: "instagram/hashtag-posts",
      options: { hashtag: "glp1", date_posted: "last-week" },
    });
    expect(one("tiktok", "hashtag", "glp1").options).toEqual({
      query: "#glp1",
      date_posted: "this-week",
      sort_by: "date-posted",
      trim: true,
    });
    expect(one("tiktok", "search", "glp1 side effects").options).toMatchObject({
      query: "glp1 side effects",
    });
    expect(one("reddit", "subreddit", "Semaglutide")).toMatchObject({
      capability: "reddit/subreddit-posts",
      options: { subreddit: "Semaglutide", sort: "new", trim: true },
    });
    expect(one("reddit", "search", "compounded semaglutide")).toMatchObject({
      capability: "reddit/search-posts",
      options: { query: "compounded semaglutide", timeframe: "week" },
    });
    expect(
      communityRequest(
        {
          platform: "x",
          terms: [
            { id: "1", kind: "hashtag", term: "glp1" },
            { id: "2", kind: "search", term: "custom prom dress" },
          ],
        },
        NOW,
      ),
    ).toEqual({
      provider: "anyapi",
      capability: "twitter/search",
      options: {
        query:
          '(#glp1 OR "custom prom dress") since:2026-12-01 -filter:replies -filter:retweets lang:en min_faves:5',
        queryType: "Latest",
      },
    });
  });
});

describe("parseCommunityPage (spike fixtures)", () => {
  it("Instagram: keeps the week's posts once, without ads", () => {
    const page = parseCommunityPage("instagram", igPage, NOW);
    expect(page).toMatchObject({ kind: "ok", creditsCost: 1 });
    if (page.kind !== "ok") return;
    expect(page.posts.map((p) => p.author)).toEqual(["ig_user1", "ig_user2"]);
    expect(page.dropped).toBe(2); // the repeat and the ad
    const p = page.posts[0];
    expect(p.url).toMatch(/^https:\/\/www\.instagram\.com\/p\//);
    expect(p.author_name).toBe("IG Person 1");
    expect(p.likes).toBeGreaterThan(0);
    expect(p.thumb_source).toMatch(/cdninstagram/);
    expect(p.community).toBeNull();
  });

  it("TikTok: picks the JPEG cover, not the HEIC one, and skips ads", () => {
    const page = parseCommunityPage("tiktok", ttPage, NOW);
    if (page.kind !== "ok") throw new Error("expected ok");
    expect(page.posts).toHaveLength(2);
    expect(page.posts[0].thumb_source).toMatch(/\.jpeg\?/);
    expect(page.posts[0].url).toMatch(/^https:\/\/www\.tiktok\.com\/@tt_user1\/video\//);
    expect(page.posts[0].posted_at).toBe("2026-12-06T12:55:41.000Z");
  });

  it("Reddit: subreddit and search posts, with the subreddit and the comments link", () => {
    for (const body of [rdSub, rdSearch]) {
      const page = parseCommunityPage("reddit", body, NOW);
      if (page.kind !== "ok") throw new Error("expected ok");
      expect(page.creditsCost).toBe(1);
      for (const p of page.posts) {
        expect(p.community).toBeTruthy();
        expect(p.url).toMatch(/^https:\/\/www\.reddit\.com\/r\/[^/]+\/comments\//);
        expect(p.title.length).toBeGreaterThan(0);
        expect(p.thumb_source).toBeNull();
      }
    }
    const sub = parseCommunityPage("reddit", rdSub, NOW);
    expect(sub.kind === "ok" && sub.posts.length).toBe(2);
  });

  it("Reddit: a subreddit that doesn't exist is not_found and costs 0", () => {
    expect(parseCommunityPage("reddit", rdMissing, NOW)).toMatchObject({
      kind: "error",
      code: "not_found",
      creditsCost: 0,
    });
  });

  it("drops posts older than a week", () => {
    const page = parseCommunityPage("reddit", rdSearch, Date.parse("2027-01-30T00:00:00Z"));
    expect(page).toMatchObject({ kind: "ok", posts: [], dropped: 2 });
  });

  it("X: leaves out replies, reposts, stock talk, news and big outlets", () => {
    const page = parseCommunityPage("x", xPage, NOW);
    if (page.kind !== "ok") throw new Error("expected ok");
    expect(page.creditsCost).toBe(5);
    expect(page.posts.map((p) => p.author)).toEqual(["x_person1", "x_person2"]);
    expect(page.dropped).toBe(6);
    expect(page.posts[0].url).toBe("https://x.com/x_person1/status/101");
    expect(page.posts[0].comments).toBe(3);
  });

  it("answers bad_response when there's no result", () => {
    expect(parseCommunityPage("x", {}, NOW)).toMatchObject({ kind: "error", code: "bad_response" });
  });
});

describe("xNoise", () => {
  const x = (o: Record<string, unknown>) =>
    xNoise({ text: "Week 3 on GLP1", authorUsername: "a", authorName: "A", ...o });
  it("keeps ordinary people", () => expect(x({})).toBeNull());
  it("reads cashtags, not prices", () => {
    expect(x({ text: "$NVO up 4% today" })).toBe("cashtag");
    expect(x({ text: "Is $129 a month too much?" })).toBeNull();
  });
  it("reads news and finance accounts and headlines", () => {
    expect(x({ authorName: "Daily Health News" })).toBe("news");
    expect(x({ authorUsername: "glp_investor" })).toBe("news");
    expect(x({ text: "BREAKING: new trial results" })).toBe("news");
    expect(x({ authorFollowers: 2_000_000 })).toBe("outlet");
    expect(x({ authorName: "autumn 18+ ONLY" })).toBe("adult");
    expect(x({ isReply: true })).toBe("reply");
  });
});

describe("foundVia / mergeFoundVia / paths / status", () => {
  const p = (body: string) => ({ title: "", body }) as FoundPost;
  it("labels a one-term task with its term", () => {
    expect(foundVia([{ kind: "subreddit", term: "Pageants" }], p("anything"))).toEqual([
      "r/Pageants",
    ]);
  });
  it("finds which X terms a post mentions, else gives all of them", () => {
    const terms = [
      { kind: "hashtag" as const, term: "glp1" },
      { kind: "search" as const, term: "custom prom dress" },
    ];
    expect(foundVia(terms, p("Week 3 on #GLP1 now"))).toEqual(["#glp1"]);
    expect(foundVia(terms, p("anyone know a Custom  prom dress maker?"))).toEqual([
      '"custom prom dress"',
    ]);
    expect(foundVia(terms, p("#glp1s are everywhere"))).toEqual(["#glp1", '"custom prom dress"']);
  });
  it("adds new labels once", () => {
    expect(mergeFoundVia(["#glp1"], ["#GLP1", "r/Semaglutide"])).toEqual([
      "#glp1",
      "r/Semaglutide",
    ]);
    expect(mergeFoundVia(null, ["#a"])).toEqual(["#a"]);
  });
  it("puts thumbnails under {client}/community/", () => {
    expect(communityThumbPath("c1", "p1", "image/webp")).toBe("c1/community/p1.webp");
    expect(communityThumbPath("c1", "p1", "image/jpeg")).toBe("c1/community/p1.jpg");
  });
  it("tells done, partial and failed runs apart", () => {
    expect(runStatus(["done", "done"])).toBe("done");
    expect(runStatus(["done", "failed"])).toBe("partial");
    expect(runStatus(["failed"])).toBe("failed");
    expect(runStatus([])).toBe("done");
  });
});

describe("Find posts on some platforms (9 Dec)", () => {
  const terms = [
    term("instagram", "hashtag", "a"),
    term("instagram", "hashtag", "b"),
    term("reddit", "subreddit", "Pageants"),
    term("x", "search", "custom prom dress"),
    term("x", "hashtag", "promdress"),
  ];
  it("rows per watched platform: terms and the most each can cost (X: one search for all)", () => {
    expect(platformBreakdown(terms, NOW)).toEqual([
      { platform: "instagram", terms: 2, credits: 2 },
      { platform: "reddit", terms: 1, credits: 1 },
      { platform: "x", terms: 2, credits: 5 },
    ]);
  });
  it("keeps only the platforms asked for; unknown or none = every platform", () => {
    expect(parsePlatforms(["x", "reddit", "facebook", "x"])).toEqual(["reddit", "x"]);
    expect(parsePlatforms("x")).toBeNull();
    expect(parsePlatforms([])).toBeNull();
    expect(onPlatforms(terms, ["reddit"]).map((t) => t.term)).toEqual(["Pageants"]);
    expect(onPlatforms(terms, null)).toHaveLength(5);
  });
});

describe("Reddit: a page that comes back empty (9 Dec fix)", () => {
  it("tries once more with another sort, so it isn't the same cached answer", () => {
    const sub = {
      platform: "reddit" as const,
      terms: [{ id: "1", kind: "subreddit" as const, term: "weddingdress" }],
    };
    expect(retryRequest(sub, NOW).options).toEqual({
      subreddit: "weddingdress",
      sort: "hot",
      trim: true,
    });
    const search = {
      platform: "reddit" as const,
      terms: [{ id: "1", kind: "search" as const, term: "a b" }],
    };
    expect(retryRequest(search, NOW).options).toMatchObject({
      query: "a b",
      sort: "new",
      timeframe: "week",
    });
    const ig = {
      platform: "instagram" as const,
      terms: [{ id: "1", kind: "hashtag" as const, term: "x" }],
    };
    expect(retryRequest(ig, NOW)).toEqual(communityRequest(ig, NOW));
  });

  it("says why a page found nothing: empty (nothing sent) or none from the last 7 days", () => {
    const page = parseCommunityPage("reddit", rdSub, NOW);
    expect(page.kind === "ok" && page.listed).toBeGreaterThan(0);
    expect(page.kind === "ok" && pageNote(page)).toBeNull();
    expect(pageNote({ posts: [], listed: 0 })).toBe("empty");
    expect(pageNote({ posts: [], listed: 25 })).toBe("none_recent");
    const later = parseCommunityPage("reddit", rdSub, NOW + 30 * 86_400_000);
    expect(later.kind === "ok" && pageNote(later)).toBe("none_recent");
  });
});
