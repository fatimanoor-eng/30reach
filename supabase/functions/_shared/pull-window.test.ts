import { describe, expect, it } from "vitest";
import { lastRealCredits } from "./carry-logic";
import {
  estimate,
  LONG_PAGE_CAP,
  LONG_WINDOW_DAYS,
  PAGE_CAP,
  type Platform,
  PLATFORMS,
  scaleCredits,
  taskPageCap,
  WINDOW_DAYS,
  windowOf,
} from "./pull-logic";

describe("the 90-day range (3 Dec): only when asked", () => {
  it("days is 30 unless it's exactly 90", () => {
    expect(windowOf(undefined)).toBe(30);
    expect(windowOf(90)).toBe(90);
    expect(windowOf("90")).toBe(30);
    expect(windowOf(365)).toBe(30);
  });
  it("30 days keeps today's page caps; 90 days reads further where it helps; Facebook stays at 12 posts", () => {
    const at = (days: number) =>
      Object.fromEntries(
        PLATFORMS.map((p) => [p, taskPageCap(p, days > 30 ? LONG_PAGE_CAP : PAGE_CAP, days)]),
      );
    expect(at(WINDOW_DAYS)).toEqual({
      instagram: 4,
      tiktok: 4,
      linkedin: 2,
      facebook: 4,
      x: 3,
      youtube: 4,
    });
    expect(at(LONG_WINDOW_DAYS)).toEqual({
      instagram: 10,
      tiktok: 8,
      linkedin: 2,
      facebook: 4,
      x: 5,
      youtube: 4,
    });
  });
});

describe("90-day estimate", () => {
  const brands = ["self", "c1", "c2", "c3", "c4", "c5", "c6"];
  const tasks = (platforms: Platform[]) =>
    platforms.flatMap((platform) => brands.map((competitorId) => ({ competitorId, platform })));

  it("first pull: OBU's 7 brands on Instagram + TikTok add about 140 credits", () => {
    const t = tasks(["instagram", "tiktok"]);
    const thirty = estimate(t, new Map(), PAGE_CAP, 30);
    const ninety = estimate(t, new Map(), LONG_PAGE_CAP, 90);
    expect(thirty.expected).toBe(70);
    expect(ninety.perPlatform.instagram.expected - thirty.perPlatform.instagram.expected).toBe(84);
    expect(ninety.perPlatform.tiktok.expected - thirty.perPlatform.tiktok.expected).toBe(56);
    expect(ninety.expected - thirty.expected).toBe(140);
    // The ceiling the credits check uses: 7 × (10 + 8) pages × 2.
    expect(ninety.max).toBe(252);
  });
  it("Facebook costs the same; LinkedIn a little more; YouTube stays free", () => {
    const t = tasks(["facebook", "linkedin", "youtube"]);
    const thirty = estimate(t, new Map(), PAGE_CAP, 30).perPlatform;
    const ninety = estimate(t, new Map(), LONG_PAGE_CAP, 90).perPlatform;
    expect(ninety.facebook).toEqual(thirty.facebook);
    expect(ninety.linkedin.expected - thirty.linkedin.expected).toBe(7);
    expect(ninety.youtube.expected).toBe(0);
  });
  it("last time's costs are scaled to the range (and never past the ceiling)", () => {
    expect(scaleCredits(6, "instagram", 30, 90)).toBe(18);
    expect(scaleCredits(18, "instagram", 90, 30)).toBe(6);
    expect(scaleCredits(4, "facebook", 30, 90)).toBe(4);
    expect(scaleCredits(7, "tiktok", 30, 30)).toBe(7);
    const recent = [
      {
        windowDays: 30,
        tasks: [
          { competitor_id: "c1", platform: "instagram", credits_used: 8, error_code: null },
          { competitor_id: "c1", platform: "tiktok", credits_used: 2, error_code: null },
        ],
      },
    ];
    const last = lastRealCredits(recent, 90);
    expect(last.get("c1:instagram")).toBe(24);
    const est = estimate(
      [
        { competitorId: "c1", platform: "instagram" },
        { competitorId: "c1", platform: "tiktok" },
      ],
      last,
      LONG_PAGE_CAP,
      90,
    );
    expect(est.perPlatform.instagram.expected).toBe(20); // 10 pages × 2
    expect(est.perPlatform.tiktok.expected).toBe(6);
    // A 90-day pull read back for a 30-day one.
    expect(lastRealCredits([{ ...recent[0], windowDays: 90 }], 30).get("c1:instagram")).toBe(3);
  });
});
