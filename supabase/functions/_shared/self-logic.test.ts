import { describe, expect, it } from "vitest";
import { estimate, PLATFORMS } from "./pull-logic";
import { selfColumns, selfCredits, selfPlatforms, selfTarget } from "./self-logic";

describe("selfTarget: Client settings accounts → what a pull reads", () => {
  it("reads handles, @handles and profile links", () => {
    expect(selfTarget("instagram", "@OBUHealth")).toBe("obuhealth");
    expect(selfTarget("instagram", "https://www.instagram.com/obuhealth/?hl=en")).toBe("obuhealth");
    expect(selfTarget("tiktok", "https://www.tiktok.com/@obu.health?lang=en")).toBe("obu.health");
    expect(selfTarget("x", "https://x.com/ObuHealth")).toBe("obuhealth");
    expect(selfTarget("youtube", "youtube.com/@OBUHealth")).toBe("obuhealth");
  });
  it("stores LinkedIn and Facebook as their canonical page URLs", () => {
    expect(selfTarget("linkedin", "linkedin.com/company/obu-health")).toBe(
      "https://www.linkedin.com/company/obu-health/",
    );
    expect(selfTarget("facebook", "https://m.facebook.com/obuhealth/")).toBe(
      "https://www.facebook.com/obuhealth",
    );
  });
  it("refuses what isn't an account (so that platform isn't pulled)", () => {
    expect(selfTarget("instagram", null)).toBeNull();
    expect(selfTarget("instagram", "  ")).toBeNull();
    expect(selfTarget("instagram", "https://obuhealth.com/instagram")).toBeNull();
    expect(selfTarget("tiktok", "a")).toBeNull();
    expect(selfTarget("linkedin", "https://www.linkedin.com/in/someone")).toBeNull();
  });
});

describe("selfColumns: the self row's handles", () => {
  const row = (
    platform: string,
    state: string,
    handle: string | null,
    url: string | null = null,
  ) => ({
    platform,
    state,
    account_handle: handle,
    account_url: url,
  });
  it("copies tracked platforms with an account; everything else is cleared", () => {
    const cols = selfColumns([
      row("instagram", "on", "@obuhealth"),
      row("tiktok", "off", "obuhealth"), // switched off → not pulled
      row("linkedin", "on", null, "https://www.linkedin.com/company/obu-health/"),
      row("facebook", "on", null), // tracked, no account → not pulled
      row("pinterest", "on", "obuhealth"), // not pullable yet
    ]);
    expect(cols).toEqual({
      instagram_handle: "obuhealth",
      tiktok_handle: null,
      linkedin_url: "https://www.linkedin.com/company/obu-health/",
      facebook_url: null,
      x_handle: null,
      youtube_handle: null,
    });
    expect(selfPlatforms(cols)).toEqual(["instagram", "linkedin"]);
  });
  it("falls back to the website link when there's no handle", () => {
    expect(
      selfColumns([row("instagram", "on", "not a handle!", "https://instagram.com/obuhealth")])
        .instagram_handle,
    ).toBe("obuhealth");
  });
  it("no accounts → no platforms", () => {
    expect(selfPlatforms(selfColumns([]))).toEqual([]);
  });
});

describe("selfCredits: the Refresh picker's cost line", () => {
  it("is what the self row adds per platform (X shares one search, so nothing)", () => {
    const comp = PLATFORMS.flatMap((platform) => [
      { competitorId: "c1", platform },
      { competitorId: "c2", platform },
    ]);
    const self = [
      { competitorId: "me", platform: "instagram" as const },
      { competitorId: "me", platform: "tiktok" as const },
      { competitorId: "me", platform: "x" as const },
      { competitorId: "me", platform: "youtube" as const },
    ];
    const last = new Map<string, number>([["me:tiktok", 2]]);
    const out = selfCredits(
      estimate([...comp, ...self], last, 4).perPlatform,
      estimate(comp, last, 4).perPlatform,
    );
    expect(out).toEqual({ instagram: 6, tiktok: 2 });
  });
});
