import { describe, expect, it } from "vitest";
import * as server from "../../../supabase/functions/_shared/community-logic";
import {
  addedLine,
  estimateCredits,
  SORTS,
  sortOf,
  parseTerm,
  parseTermOn,
  termHintFor,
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
      error: "Reddit uses communities (r/…) or phrases, not hashtags.",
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

describe("Newest or Top, per term (10 Dec)", () => {
  it("Instagram can only list newest; X costs one search per sort", () => {
    expect(sortOf({ platform: "instagram", sort: "top" })).toBe("newest");
    expect(sortOf({ platform: "reddit", sort: "top" })).toBe("top");
    expect(sortOf({ platform: "x" })).toBe("newest");
    expect(estimateCredits([{ platform: "x" }, { platform: "x" }])).toBe(5);
    expect(estimateCredits([{ platform: "x", sort: "top" }, { platform: "x" }])).toBe(10);
    expect(estimateCredits([{ platform: "reddit", sort: "top" }])).toBe(1);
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
    const sorted = [
      { platform: "x" as const, sort: "top" as const },
      { platform: "x" as const },
      { platform: "instagram" as const, sort: "top" as const },
    ];
    expect(estimateCredits(sorted)).toBe(server.estimateCredits(sorted));
    expect(SORTS).toEqual(server.SORTS);
    expect(termLabel({ kind: "search", term: "a b" })).toBe(
      server.termLabel({ kind: "search", term: "a b" }),
    );
  });
});

describe("one term on several platforms (9 Dec)", () => {
  it("a hashtag goes to every ticked platform that has hashtags; Reddit says why it's left out", () => {
    const r = parseTermOn(["instagram", "tiktok", "x", "reddit"], "#glp1");
    expect(r.ok && r.terms.map((t) => [t.platform, t.kind, t.term])).toEqual([
      ["instagram", "hashtag", "glp1"],
      ["tiktok", "hashtag", "glp1"],
      ["x", "hashtag", "glp1"],
    ]);
    expect(r.ok && addedLine(r)).toBe(
      "Added on Instagram, TikTok and X. Reddit uses communities (r/…) or phrases.",
    );
  });

  it("a phrase skips Instagram; r/name is Reddit only, whatever is ticked", () => {
    const r = parseTermOn(["instagram", "tiktok"], "first week tips");
    expect(r.ok && r.terms.map((t) => t.platform)).toEqual(["tiktok"]);
    expect(r.ok && addedLine(r)).toBe("Added on TikTok. Instagram only watches one-word hashtags.");
    const sub = parseTermOn(["instagram"], "r/weddingdress");
    expect(sub).toEqual({
      ok: true,
      terms: [{ ok: true, platform: "reddit", kind: "subreddit", term: "weddingdress" }],
      skipped: [],
    });
  });

  it("nothing fits → the reason; nothing ticked → asks for one", () => {
    expect(parseTermOn(["reddit"], "#glp1")).toEqual({
      ok: false,
      error: "Reddit uses communities (r/…) or phrases, not hashtags.",
    });
    expect(parseTermOn([], "#glp1")).toEqual({ ok: false, error: "Tick at least one platform." });
  });

  it("placeholders follow the ticked platforms and never name a topic", () => {
    expect(termHintFor(["reddit"])).toBe("e.g. r/subreddit or a phrase");
    expect(termHintFor(["instagram"])).toBe("e.g. #hashtag");
    expect(termHintFor(["instagram", "tiktok"])).toBe("e.g. #hashtag or a phrase");
    expect(termHintFor(["instagram", "reddit"])).toBe("e.g. #hashtag, a phrase or r/subreddit");
  });
});
