import { describe, expect, it } from "vitest";
import * as server from "../../../supabase/functions/_shared/community-logic";
import {
  estimateCredits,
  parseTerm,
  sameTerm,
  termLabel,
  watchlistCostLine,
  type CommunityPlatform,
} from "./community-rules";

describe("parseTerm", () => {
  it("reads subreddits in any form and switches to Reddit", () => {
    for (const raw of [
      "r/Semaglutide",
      "/r/Semaglutide",
      "https://www.reddit.com/r/Semaglutide/",
      " R/Semaglutide ",
    ]) {
      expect(parseTerm("instagram", raw)).toEqual({
        ok: true,
        platform: "reddit",
        kind: "subreddit",
        term: "Semaglutide",
      });
    }
    expect(parseTerm("reddit", "r/a").ok).toBe(false); // too short
    expect(parseTerm("reddit", "r/no-dashes").ok).toBe(false);
  });

  it("reads hashtags, but not on Reddit", () => {
    expect(parseTerm("tiktok", "#glp1")).toEqual({
      ok: true,
      platform: "tiktok",
      kind: "hashtag",
      term: "glp1",
    });
    expect(parseTerm("x", "#GLP1")).toEqual({
      ok: true,
      platform: "x",
      kind: "hashtag",
      term: "GLP1",
    });
    expect(parseTerm("instagram", "#pageant dress").ok).toBe(false);
    expect(parseTerm("reddit", "#glp1")).toMatchObject({
      ok: false,
      error: expect.stringContaining("Reddit has no hashtags"),
    });
    expect(parseTerm("instagram", "#élégance")).toMatchObject({ ok: true, term: "élégance" });
  });

  it("makes one word a hashtag on Instagram and a search elsewhere", () => {
    expect(parseTerm("instagram", "glp1")).toMatchObject({
      ok: true,
      kind: "hashtag",
      term: "glp1",
    });
    expect(parseTerm("tiktok", "glp1")).toMatchObject({ ok: true, kind: "search", term: "glp1" });
    expect(parseTerm("reddit", "ozempic")).toMatchObject({
      ok: true,
      kind: "search",
      term: "ozempic",
    });
  });

  it("makes phrases search terms (quotes optional), never on Instagram", () => {
    expect(parseTerm("x", '"custom prom dress"')).toEqual({
      ok: true,
      platform: "x",
      kind: "search",
      term: "custom prom dress",
    });
    expect(parseTerm("reddit", "  compounded   semaglutide ")).toMatchObject({
      term: "compounded semaglutide",
    });
    expect(parseTerm("instagram", "custom prom dress")).toMatchObject({
      ok: false,
      error: expect.stringContaining("only watch hashtags"),
    });
    expect(parseTerm("x", "a".repeat(81)).ok).toBe(false);
  });

  it("refuses empty input", () => {
    expect(parseTerm("x", "   ").ok).toBe(false);
    expect(parseTerm("x", '""').ok).toBe(false);
  });
});

describe("labels, duplicates and cost", () => {
  it("labels each kind", () => {
    expect(termLabel({ kind: "hashtag", term: "glp1" })).toBe("#glp1");
    expect(termLabel({ kind: "subreddit", term: "Pageants" })).toBe("r/Pageants");
    expect(termLabel({ kind: "search", term: "custom prom dress" })).toBe('"custom prom dress"');
  });

  it("treats terms that differ only in case as the same", () => {
    const a = { platform: "instagram" as const, kind: "hashtag" as const, term: "GLP1" };
    expect(sameTerm(a, { ...a, term: "glp1" })).toBe(true);
    expect(sameTerm(a, { ...a, platform: "tiktok" })).toBe(false);
  });

  it("costs 1 per Instagram / TikTok / Reddit term and 5 for all X terms together", () => {
    const t = (platform: CommunityPlatform) => ({ platform });
    expect(estimateCredits([])).toBe(0);
    // Figma 21b: 2 Instagram hashtags, 1 subreddit, 1 X phrase → about 8.
    expect(estimateCredits([t("instagram"), t("instagram"), t("reddit"), t("x")])).toBe(8);
    expect(estimateCredits([t("x"), t("x"), t("x")])).toBe(5);
    expect(watchlistCostLine([t("instagram"), t("instagram"), t("reddit"), t("x")])).toBe(
      "4 picked · about 8 credits each time you find posts",
    );
    expect(watchlistCostLine([t("reddit")])).toBe(
      "1 picked · about 1 credit each time you find posts",
    );
    expect(watchlistCostLine([])).toBe("Pick at least one to find posts");
  });
});

describe("mirror of supabase/functions/_shared/community-logic.ts", () => {
  it("gives the same answers", () => {
    const inputs = [
      "r/Semaglutide",
      "#glp1",
      "glp1",
      '"custom prom dress"',
      "#bad tag",
      "",
      "https://reddit.com/r/Zepbound",
    ];
    for (const platform of server.COMMUNITY_PLATFORMS) {
      for (const raw of inputs)
        expect(parseTerm(platform, raw)).toEqual(server.parseTerm(platform, raw));
    }
    const terms = [
      { platform: "x" as const },
      { platform: "tiktok" as const },
      { platform: "x" as const },
    ];
    expect(estimateCredits(terms)).toBe(server.estimateCredits(terms));
    expect(termLabel({ kind: "search", term: "a b" })).toBe(
      server.termLabel({ kind: "search", term: "a b" }),
    );
  });
});
