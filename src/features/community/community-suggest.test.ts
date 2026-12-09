import { describe, expect, it } from "vitest";
import {
  newlyRising,
  risingTags,
  suggestions,
  type TagPost,
  topCompetitorTags,
  trendsFresh,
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
});
