import { describe, expect, it } from "vitest";
import { parseTrendsInput } from "../../../supabase/functions/_shared/trends-logic";
import {
  ideaDetail,
  newlyRising,
  ownTags,
  risingTags,
  suggestions,
  type TagPost,
  topCompetitorTags,
  trendsFresh,
  trendsKeyFor,
  trendsKeyword,
} from "./community-suggest";

const post = (competitor_id: string, platform: string, ...hashtags: string[]): TagPost => ({
  competitor_id,
  platform,
  hashtags,
});
const SELF = new Set(["me"]);

// Latest pull: #mealprep on 4 posts (was 1), #proteinbreakfast new on 2, #wellness steady (3 → 3),
// #fyp too broad, #onlyonce on 1 post, the client's own posts never count, LinkedIn can't be watched.
const latest = [
  post("a", "instagram", "mealprep", "wellness", "fyp"),
  post("b", "instagram", "mealprep", "wellness"),
  post("a", "instagram", "mealprep", "proteinbreakfast"),
  post("c", "tiktok", "mealprep"),
  post("c", "instagram", "mealprep", "proteinbreakfast", "wellness"),
  post("a", "instagram", "onlyonce"),
  post("me", "instagram", "ourbrand", "ourbrand2"),
  post("me", "instagram", "ourbrand"),
  post("a", "linkedin", "career", "career"),
  post("b", "linkedin", "career"),
];
const previous = [
  post("a", "instagram", "mealprep", "wellness"),
  post("b", "instagram", "wellness"),
  post("c", "instagram", "wellness"),
];

describe("competitors' hashtags (19f, free)", () => {
  it("most used: 2+ posts, per platform, not the client's own, not the too-broad ones", () => {
    expect(topCompetitorTags(latest, SELF).map((s) => [s.platform, s.term, s.detail])).toEqual([
      ["instagram", "mealprep", "4 posts"],
      ["instagram", "wellness", "3 posts"],
      ["instagram", "proteinbreakfast", "2 posts"],
    ]);
  });

  it("rising: at least twice as often as the pull before (or new), fastest first; none without one", () => {
    expect(risingTags(latest, previous, SELF).map((s) => [s.term, s.detail])).toEqual([
      ["mealprep", "1 → 4 posts"],
      ["proteinbreakfast", "new · 2 posts"],
    ]);
    expect(risingTags(latest, null, SELF)).toEqual([]);
  });

  it("chips: rising first, each term once, nothing already watched", () => {
    const list = suggestions(latest, previous, SELF, [
      { platform: "instagram", kind: "hashtag", term: "ProteinBreakfast" },
    ]);
    expect(list.map((s) => [s.term, s.source])).toEqual([
      ["mealprep", "rising"],
      ["wellness", "competitors"],
    ]);
  });

  it("the toast after a pull: one newly rising tag, offered once", () => {
    const first = newlyRising(latest, previous, SELF, [], new Set());
    expect(first?.term).toBe("mealprep");
    const next = newlyRising(latest, previous, SELF, [], new Set(["instagram:hashtag:mealprep"]));
    expect(next?.term).toBe("proteinbreakfast");
    expect(
      newlyRising(
        latest,
        previous,
        SELF,
        [],
        new Set(["instagram:hashtag:mealprep", "instagram:hashtag:proteinbreakfast"]),
      ),
    ).toBeNull();
  });
});

describe("your hashtags (10 Dec)", () => {
  it("the client's own tags, most used first, with average engagement; competitors never count", () => {
    const own = [
      {
        competitor_id: "me",
        platform: "instagram",
        hashtags: ["ourbrand", "mealprep"],
        likes: 100,
        comments: 20,
      },
      {
        competitor_id: "me",
        platform: "instagram",
        hashtags: ["ourbrand", "fyp"],
        likes: 1900,
        comments: 80,
      },
      { competitor_id: "me", platform: "tiktok", hashtags: ["glp1"], likes: 30, comments: null },
      { competitor_id: "me", platform: "linkedin", hashtags: ["career"], likes: 5, comments: 1 },
      {
        competitor_id: "a",
        platform: "instagram",
        hashtags: ["mealprep"],
        likes: 9999,
        comments: 0,
      },
    ];
    expect(ownTags(own, SELF, []).map((s) => [s.platform, s.term, s.source, s.detail])).toEqual([
      ["instagram", "ourbrand", "yours", "2 posts · avg 1.1K"],
      ["instagram", "mealprep", "yours", "1 post · avg 120"],
      ["tiktok", "glp1", "yours", "1 post · avg 30"],
    ]);
    expect(
      ownTags(own, SELF, [{ platform: "instagram", kind: "hashtag", term: "OurBrand" }]).map(
        (s) => s.term,
      ),
    ).toEqual(["mealprep", "glp1"]);
  });

  it("Blip's ideas say one stat: a subreddit's size or activity, else the pillar", () => {
    expect(ideaDetail({ kind: "subreddit", term: "x", pillar: "", members: 12400 })).toBe(
      "12.4K members",
    );
    expect(ideaDetail({ kind: "subreddit", term: "x", pillar: "", weekPosts: 25 })).toBe(
      "25+ posts this week",
    );
    expect(ideaDetail({ kind: "subreddit", term: "x", pillar: "A", weekPosts: 1 })).toBe(
      "1 post this week",
    );
    expect(ideaDetail({ kind: "hashtag", term: "x", pillar: "Meal prep" })).toBe("Meal prep");
    expect(ideaDetail({ kind: "hashtag", term: "x", pillar: "" })).toBe("Fits the brand");
  });
});

describe("Google Trends (opt-in)", () => {
  it("offers the first phrase on the watchlist, else the first hashtag", () => {
    expect(
      trendsKeyword([
        { kind: "hashtag", term: "glp1" },
        { kind: "search", term: "first week" },
      ]),
    ).toBe("first week");
    expect(trendsKeyword([{ kind: "hashtag", term: "glp1" }])).toBe("glp1");
    expect(trendsKeyword([])).toBe("");
  });

  it("a check is kept 7 days", () => {
    const check = {
      keyword: "x",
      rising: [],
      lowVolume: false,
      creditsUsed: 5,
      checkedAt: "2026-12-01T10:00:00Z",
    };
    expect(trendsFresh(check, Date.parse("2026-12-07T10:00:00Z"))).toBe(true);
    expect(trendsFresh(check, Date.parse("2026-12-08T10:00:01Z"))).toBe(false);
    expect(trendsFresh(null)).toBe(false);
  });

  it("names a keyword the way the server saves it, so a teammate's check is found (9 Dec)", () => {
    const id = "6f1c7e0a-3b7d-4c55-9a51-1f9b6d2a8e10";
    for (const raw of [
      ' "#Meal Prep, ideas" ',
      "r/Pageants",
      "GLP1",
      "  meal   prep ",
      "a",
      "x".repeat(61),
    ]) {
      const server = parseTrendsInput({ clientId: id, keyword: raw });
      expect(trendsKeyFor(raw)).toBe("keyword" in server ? server.keyword : "");
    }
    expect(trendsKeyFor("Meal Prep")).toBe(trendsKeyFor("meal prep"));
  });
});
