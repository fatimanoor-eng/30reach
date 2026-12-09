import { describe, expect, it } from "vitest";
import rdMissing from "./fixtures/community-rd-missing.json";
import rdSub from "./fixtures/community-rd-subreddit.json";
import {
  MAX_CHECKS,
  parseIdeasInput,
  parseSubredditCheck,
  pillarsFrom,
  reusableChecks,
  shownIdeas,
  toCheck,
  validateIdeas,
  watchedKeys,
} from "./ideas-logic";

const ID = "6f1c7e0a-3b7d-4c55-9a51-1f9b6d2a8e10";
const pillars = pillarsFrom([
  { id: "1", name: "Meal prep", description: "Simple meals on GLP-1" },
  { id: "2", name: "First weeks" },
  { name: "" },
]);

describe("Blip's watchlist ideas (10 Dec)", () => {
  it("needs a client", () => {
    expect(parseIdeasInput({ clientId: ID })).toEqual({ clientId: ID });
    expect(parseIdeasInput({ clientId: "x" })).toEqual({ error: "client_required" });
    expect(pillars.map((p) => p.name)).toEqual(["Meal prep", "First weeks"]);
  });

  it("keeps clean hashtags and subreddits once each, nothing watched, nothing too broad", () => {
    const ideas = validateIdeas(
      {
        hashtags: [
          { tag: "#MealPrep", pillar: "meal prep" },
          { tag: "mealprep", pillar: "" },
          { tag: "fyp", pillar: "" },
          { tag: "two words", pillar: "" },
          { tag: "glp1", pillar: "Made up pillar" },
          { tag: "proteinbreakfast", pillar: "Meal prep" },
        ],
        subreddits: [
          { name: "r/Semaglutide", pillar: "First weeks" },
          { name: "Zepbound", pillar: "" },
          { name: "not a sub!", pillar: "" },
        ],
      },
      {
        watched: watchedKeys([
          { kind: "hashtag", term: "GLP1" },
          { kind: "search", term: "x" },
        ]),
        pillars,
      },
    );
    expect(ideas).toEqual([
      { kind: "hashtag", term: "mealprep", pillar: "Meal prep" },
      { kind: "hashtag", term: "proteinbreakfast", pillar: "Meal prep" },
      { kind: "subreddit", term: "Semaglutide", pillar: "First weeks" },
      { kind: "subreddit", term: "Zepbound", pillar: "" },
    ]);
    expect(validateIdeas({ hashtags: [], subreddits: [] }, { watched: [], pillars })).toBeNull();
  });

  it("checks a subreddit: a real one has this week's posts, a made-up one costs 0 and is missing", () => {
    const now = Date.parse("2026-12-08T13:00:00Z");
    const real = parseSubredditCheck("semaglutide", rdSub, now);
    expect(real.check).toMatchObject({ name: "Semaglutide", exists: true });
    expect(real.check!.weekPosts).toBeGreaterThan(0);
    expect(real.creditsCost).toBe(1);
    const missing = parseSubredditCheck("madeupsub123", rdMissing, now);
    expect(missing).toMatchObject({ check: { exists: false }, creditsCost: 0 });
    // Any other error: unknown, so not shown and not remembered.
    expect(
      parseSubredditCheck(
        "x",
        { data: { alexandria: [{ error: { code: "upstream_error" } }] } },
        now,
      ).check,
    ).toBeNull();
  });

  it("never shows a subreddit that wasn't checked or doesn't exist; reuses checks for 30 days", () => {
    const now = Date.parse("2026-12-10T12:00:00Z");
    const known = reusableChecks(
      [
        {
          name: "Semaglutide",
          exists: true,
          weekPosts: 24,
          members: null,
          checkedAt: "2026-12-01T00:00:00Z",
        },
        {
          name: "fakesub",
          exists: false,
          weekPosts: null,
          members: null,
          checkedAt: "2026-12-01T00:00:00Z",
        },
        {
          name: "Old",
          exists: true,
          weekPosts: 3,
          members: null,
          checkedAt: "2026-11-01T00:00:00Z",
        },
      ],
      now,
    );
    expect([...known.keys()]).toEqual(["semaglutide", "fakesub"]);
    const ideas = [
      { kind: "hashtag" as const, term: "mealprep", pillar: "" },
      { kind: "subreddit" as const, term: "semaglutide", pillar: "" },
      { kind: "subreddit" as const, term: "fakesub", pillar: "" },
      { kind: "subreddit" as const, term: "Old", pillar: "" },
      { kind: "subreddit" as const, term: "a1", pillar: "" },
      { kind: "subreddit" as const, term: "a2", pillar: "" },
      { kind: "subreddit" as const, term: "a3", pillar: "" },
    ];
    expect(toCheck(ideas, known)).toEqual(["Old", "a1", "a2"]);
    expect(toCheck(ideas, known)).toHaveLength(MAX_CHECKS);
    expect(shownIdeas(ideas, known)).toEqual([
      { kind: "hashtag", term: "mealprep", pillar: "" },
      { kind: "subreddit", term: "Semaglutide", pillar: "", weekPosts: 24, members: null },
    ]);
  });
});
