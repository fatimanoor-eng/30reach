import { describe, expect, it } from "vitest";
import type { CommunityPost } from "./community-feed";
import type { Suggestion } from "./community-suggest";
import {
  AUTO_PLATFORMS,
  blockedWhy,
  costBreakdown,
  filterWorth,
  inputKind,
  newThisWeek,
  normalizeInput,
  onPlatforms,
  possiblePlatforms,
  resortIds,
  rowTag,
  watchRows,
  worthWatching,
} from "./community-watch";

describe("the add box (21c)", () => {
  it("tells hashtags, communities and phrases apart", () => {
    expect(inputKind("  ")).toBe("empty");
    expect(inputKind("#glp1tips")).toBe("hashtag");
    expect(inputKind("glp1tips")).toBe("hashtag");
    expect(inputKind("r/Zepbound")).toBe("subreddit");
    expect(inputKind("https://www.reddit.com/r/Zepbound/")).toBe("subreddit");
    expect(inputKind("glp-1 side effects")).toBe("phrase");
    expect(inputKind('"ozempic"')).toBe("phrase");
    expect(normalizeInput(" glp1tips ")).toBe("#glp1tips");
    expect(normalizeInput("glp-1 side effects")).toBe("glp-1 side effects");
  });

  it("picks platforms from the term; Reddit is off limits for a hashtag", () => {
    expect(AUTO_PLATFORMS.hashtag).toEqual(["instagram", "tiktok"]);
    expect(AUTO_PLATFORMS.subreddit).toEqual(["reddit"]);
    expect(AUTO_PLATFORMS.phrase).toEqual(["tiktok", "reddit"]);
    expect(possiblePlatforms("hashtag")).toEqual(["instagram", "tiktok", "x"]);
    expect(blockedWhy("hashtag", "reddit")).toMatch(/Reddit uses communities/);
    expect(blockedWhy("hashtag", "x")).toBeNull();
    expect(blockedWhy("phrase", "instagram")).toMatch(/Instagram only watches hashtags/);
    expect(blockedWhy("subreddit", "tiktok")).toMatch(/Reddit only/);
  });
});

const terms = [
  {
    id: "a",
    platform: "instagram",
    kind: "hashtag",
    term: "glp1",
    sort: "newest",
    source: "person",
  },
  { id: "b", platform: "tiktok", kind: "hashtag", term: "GLP1", sort: "top", source: "blip" },
  {
    id: "c",
    platform: "reddit",
    kind: "subreddit",
    term: "Semaglutide",
    sort: "newest",
    status: "not_found",
  },
  { id: "d", platform: "instagram", kind: "hashtag", term: "mealprep", sort: "newest" },
] as const;

describe("Watching: one row per term (21c)", () => {
  const rows = watchRows(terms.map((t) => ({ ...t })));

  it("groups the platforms of a term, case ignored, in the order added", () => {
    expect(rows.map((r) => r.key)).toEqual([
      "hashtag:glp1",
      "subreddit:semaglutide",
      "hashtag:mealprep",
    ]);
    expect(onPlatforms(rows[0])).toEqual(["instagram", "tiktok"]);
    expect(rows[0]).toMatchObject({ term: "glp1", sort: "top", canTop: true, source: "blip" });
    expect(rows[1].on.reddit).toEqual({ id: "c", sort: "newest", notFound: true });
    // Instagram hashtags only list newest.
    expect(rows[2]).toMatchObject({ sort: "newest", canTop: false });
  });

  it("Newest / Top changes only the terms that can sort that way", () => {
    expect(resortIds(rows[0], "newest")).toEqual([{ id: "b", sort: "newest" }]);
    expect(resortIds(rows[0], "top")).toEqual([]);
    expect(resortIds(rows[2], "top")).toEqual([]);
  });

  it("counts the posts its terms found in the last 7 days", () => {
    const now = new Date("2026-12-11T12:00:00Z");
    const post = (id: string, platform: string, via: string, at: string) =>
      ({ id, platform, found_via: [via], first_found_at: at }) as unknown as CommunityPost;
    const posts = [
      post("1", "instagram", "#glp1", "2026-12-10T00:00:00Z"),
      post("2", "tiktok", "#GLP1", "2026-12-06T00:00:00Z"),
      post("3", "tiktok", "#glp1", "2026-12-01T00:00:00Z"), // older than a week
      post("4", "x", "#glp1", "2026-12-10T00:00:00Z"), // not watched on X
    ];
    expect(newThisWeek(posts, rows[0], now)).toBe(2);
  });

  it("tags a row Yours, Rising or Blip", () => {
    const own = new Set(["mealprep"]);
    const rising = new Set(["glp1"]);
    expect(rowTag(rows[2], own, rising)).toBe("Yours");
    expect(rowTag(rows[0], own, rising)).toBe("Rising");
    expect(rowTag(rows[0], new Set(), new Set())).toBe("Blip");
    expect(rowTag(rows[1], own, rising)).toBeNull();
  });
});

describe("the cost per Find posts (21c footer)", () => {
  it("says the total, then 1 each and the X search", () => {
    expect(
      costBreakdown([
        { platform: "instagram" },
        { platform: "tiktok" },
        { platform: "reddit" },
        { platform: "x" },
        { platform: "x" },
      ]),
    ).toEqual({
      head: "About 8 credits per Find posts",
      detail: "1 each on Instagram, TikTok and Reddit, 5 for all X terms",
    });
    expect(costBreakdown([{ platform: "x", sort: "top" }, { platform: "x" }]).detail).toBe(
      "10 for X (one search for Newest, one for Top)",
    );
    expect(costBreakdown([]).head).toBe("Add a term to find posts");
  });
});

describe("Worth watching (21c)", () => {
  const s = (o: Partial<Suggestion>): Suggestion =>
    ({
      platform: "instagram",
      kind: "hashtag",
      term: "x",
      source: "competitors",
      detail: "",
      ...o,
    }) as Suggestion;
  const list = worthWatching({
    yours: [
      s({ term: "ourrecipes", source: "yours", posts: 3, avg: 140 }),
      s({ term: "weightlossjourney", platform: "tiktok", source: "yours", posts: 1, avg: 1200 }),
    ],
    competitors: [
      s({ term: "glp1community", source: "rising", posts: 4, was: 1 }),
      s({ term: "ozempicjourney", posts: 3 }),
      s({ term: "ozempicjourney", platform: "tiktok", posts: 2 }),
      s({ term: "glp1", posts: 9 }),
    ],
    ideas: [
      { kind: "hashtag", term: "proteinbreakfast", pillar: "Meal prep" },
      { kind: "subreddit", term: "Zepbound", pillar: "GLP-1", weekPosts: 25 },
    ],
    watched: [{ kind: "hashtag", term: "GLP1" }],
  });

  it("ranks rising, then yours by engagement, then checked subreddits, most used, Blip's hashtags", () => {
    expect(list.map((i) => [i.term, i.source])).toEqual([
      ["glp1community", "competitors"],
      ["weightlossjourney", "yours"],
      ["ourrecipes", "yours"],
      ["Zepbound", "blip"],
      ["ozempicjourney", "competitors"],
      ["proteinbreakfast", "blip"],
    ]);
  });

  it("gives each a plain reason, one row per term, never one already watched", () => {
    expect(list.map((i) => i.reason)).toEqual([
      "Competitors used it 4 times in the latest pull, up from 1",
      "Your best hashtag: 1.2K likes and comments per post",
      "On 3 of your posts, 140 likes and comments per post",
      "A community about GLP-1, 25+ posts this week",
      "Competitors used it 3 times in the latest pull",
      "Blip’s idea for Meal prep",
    ]);
    expect(list[0].up).toBe(true);
    expect(list[4].platforms).toEqual(["instagram", "tiktok"]);
    expect(list[5].platforms).toEqual(["instagram", "tiktok"]);
    expect(filterWorth(list, "blip").map((i) => i.term)).toEqual(["Zepbound", "proteinbreakfast"]);
    expect(filterWorth(list, "all")).toHaveLength(6);
  });
});
