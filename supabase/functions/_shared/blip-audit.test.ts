import { describe, expect, it } from "vitest";
import {
  buildSummary,
  emptyPullMessage,
  fitSummary,
  groqLimit,
  LIMITS,
  missingFromPull,
  parseGroqDuration,
  postsInView,
  type PullData,
  type SummaryPost,
} from "./ai-logic.ts";
import type { Platform } from "./pull-logic.ts";

/* Audit 1 Dec 2026, Batch 4 (Blip): #13 the summary always fits, #14 an empty pull, #15 who's missing,
 * #16 per-minute vs per-day limits. */

const PLATFORMS: Platform[] = ["instagram", "tiktok", "linkedin", "facebook", "x", "youtube"];
let n = 0;
const post = (o: Partial<SummaryPost>): SummaryPost => ({
  id: `p${++n}`,
  competitor_id: "b0",
  platform: "instagram",
  external_id: `e${n}`,
  url: `https://example.com/${n}`,
  posted_at: "2026-11-11T00:00:00Z",
  format: "video",
  caption: "A long caption that goes on about the product, the offer and the season for a while.",
  hashtags: ["tag"],
  likes: 1000 + n,
  comments: 10,
  views: 5000,
  shares: 3,
  counts_hidden: false,
  ...o,
});
const headers = (h: Record<string, string>) => ({ get: (k: string) => h[k.toLowerCase()] ?? null });

/** `brands` competitors × all 6 platforms, `per` posts each (in several formats). */
function bigPull(brands: number, per: number): PullData {
  const ids = Array.from({ length: brands }, (_, i) => `b${i}`);
  const formats = ["video", "reel", "carousel", "image", "text"] as const;
  return {
    clientName: "Big Client",
    brands: ids.map((id, i) => ({ id, name: `Competitor Number ${i + 1}` })),
    pull: { id: "pull-2", started_at: "2026-11-30T12:00:00Z" },
    posts: ids.flatMap((id) =>
      PLATFORMS.flatMap((platform) =>
        Array.from({ length: per }, (_, k) =>
          post({ competitor_id: id, platform, format: formats[k % formats.length] }),
        ),
      ),
    ),
    followers: ids.flatMap((id) =>
      PLATFORMS.map((platform) => ({
        competitor_id: id,
        platform,
        followers: 50_000,
        status: "done",
      })),
    ),
    previous: {
      id: "pull-1",
      started_at: "2026-11-20T12:00:00Z",
      posts: ids.map((id) => post({ competitor_id: id })),
    },
  };
}

describe("#13 the data summary fits the token budget", () => {
  it("8 brands × 6 platforms (≈ 6.5K tokens before) now stays under the cap", () => {
    const { json, summary, refs } = buildSummary(bigPull(8, 10));
    expect(json.length).toBeLessThanOrEqual(LIMITS.summaryChars);
    expect(summary.top_posts.length).toBe(refs.length);
    expect(summary.brands.length).toBeGreaterThan(0);
  });
  it("even 25 brands fit: the smallest rows go, and the summary says so", () => {
    const { json, summary } = buildSummary(bigPull(25, 6));
    expect(json.length).toBeLessThanOrEqual(LIMITS.summaryChars);
    expect(summary.not_in_data.some((x) => /rows \(left out to fit/.test(x))).toBe(true);
  });
  it("a small client is untouched", () => {
    const data = bigPull(2, 3);
    const { summary } = buildSummary(data);
    expect(fitSummary(summary)).toBe(summary);
    expect(summary.brands[0].formats.length).toBeGreaterThan(0);
  });
});

describe("#15 competitors with no posts and failed platforms are named", () => {
  const data: PullData = {
    clientName: "Oatly",
    brands: [
      { id: "a", name: "Oatside" },
      { id: "b", name: "Elmhurst" },
      { id: "c", name: "Planet Oat" },
      { id: "d", name: "Rude Health" },
    ],
    pull: {
      id: "p",
      started_at: "2026-11-30T12:00:00Z",
      carried: { linkedin: "2026-11-16T12:00:00Z" },
    },
    posts: [post({ competitor_id: "a", platform: "instagram" })],
    followers: [
      { competitor_id: "a", platform: "instagram", followers: 1, status: "done" },
      {
        competitor_id: "b",
        platform: "tiktok",
        followers: null,
        status: "failed",
        error_code: "not_found",
      },
      { competitor_id: "c", platform: "instagram", followers: 9, status: "done" },
      {
        competitor_id: "c",
        platform: "linkedin",
        followers: 9,
        status: "done",
        error_code: "carried",
      },
    ],
    previous: null,
  };
  it("in not_in_data, in plain words", () => {
    expect(missingFromPull(data)).toEqual([
      "Elmhurst on TikTok: the pull failed (account not found), so no posts",
      "Planet Oat on Instagram: no posts in the 30 days",
      "Rude Health: no accounts pulled, so no posts",
    ]);
    expect(buildSummary(data).summary.not_in_data).toContain(
      "Rude Health: no accounts pulled, so no posts",
    );
  });
  it("an empty pull is answered in code with the reasons (#14)", () => {
    const empty = { ...data, posts: [] };
    const text = emptyPullMessage(empty);
    expect(text).toMatch(/^The 30 Nov pull has no posts from the last 30 days/);
    expect(text).toMatch(/Elmhurst on TikTok: the pull failed/);
  });
});

describe("#16 Groq's per-minute vs per-day limit", () => {
  it("per minute: Retry-After, capped", () => {
    expect(
      groqLimit(headers({ "retry-after": "7" }), "Rate limit reached ... tokens per minute (TPM)"),
    ).toEqual({
      scope: "minute",
      retryAfter: 7,
    });
  });
  it("per day: from the body or no requests left; the wait isn't capped at 2 minutes", () => {
    expect(
      groqLimit(
        headers({ "x-ratelimit-reset-requests": "2h13m5s" }),
        "Rate limit reached for model on requests per day (RPD): Limit 1000, Used 1000",
      ),
    ).toEqual({ scope: "day", retryAfter: 2 * 3600 + 13 * 60 + 5 });
    expect(
      groqLimit(headers({ "x-ratelimit-remaining-requests": "0", "retry-after": "5400" }), ""),
    ).toEqual({ scope: "day", retryAfter: 5400 });
  });
  it("reads Groq's reset durations", () => {
    expect(parseGroqDuration("2m59.56s")).toBe(180);
    expect(parseGroqDuration("7.66s")).toBe(8);
    expect(parseGroqDuration("1h2m")).toBe(3720);
    expect(parseGroqDuration("120ms")).toBe(1);
    expect(parseGroqDuration("soon")).toBeNull();
  });
});

describe("polish #20: Blip reads the same posts as the pages", () => {
  const pull = { started_at: "2026-11-30T12:00:00Z", carried: { tiktok: "2026-11-16T12:00:00Z" } };
  const p = (platform: Platform, posted_at: string) => ({ platform, posted_at });
  it("the 30 days before each platform's pull, plus posts made while it ran", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    const kept = postsInView(
      [
        p("instagram", "2026-11-30T12:30:00Z"), // during the pull
        p("instagram", "2026-10-30T11:00:00Z"), // 31 days before
        p("tiktok", "2026-10-20T12:00:00Z"), // inside TikTok's own (older) window
        p("tiktok", "2026-10-15T12:00:00Z"), // outside it
        p("youtube", "2026-11-20T12:00:00Z"),
      ],
      pull,
      now,
    );
    expect(kept.map((x) => x.posted_at)).toEqual([
      "2026-11-30T12:30:00Z",
      "2026-10-20T12:00:00Z",
      "2026-11-20T12:00:00Z",
    ]);
    // YouTube's statistics go after 30 days, as on the pages.
    const later = Date.parse("2027-01-05T12:00:00Z");
    expect(postsInView([p("youtube", "2026-11-20T12:00:00Z")], pull, later)).toEqual([]);
  });
});
