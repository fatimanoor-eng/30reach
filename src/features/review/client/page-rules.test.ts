import { afterEach, describe, expect, it } from "vitest";
import {
  allReviewed,
  datesLine,
  doneLine,
  introKey,
  introLength,
  introSeen,
  markIntroSeen,
  markTourSeen,
  placeTourCard,
  tourKey,
  tourSeen,
  needsReview,
  nextToReview,
  postMeta,
  reviewedCount,
  startPost,
  toneOf,
  viewText,
  weekLine,
} from "./page-rules";
import { newLinkMailto, NEW_LINK_CONTACTS } from "../../../lib/agency";
import type { ReviewPlatform } from "../review-rules";

type S = "to_review" | "approved" | "changes";
const post = (
  id: string,
  statuses: Partial<Record<ReviewPlatform, S>>,
  client_status = "waiting",
) => ({
  id,
  client_status: client_status as "waiting" | "approved" | "changes",
  versions: Object.entries(statuses).map(([platform, status]) => ({
    platform: platform as ReviewPlatform,
    status: status as S,
  })),
});
const img = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    url: `u${i}`,
    type: "image" as const,
    width: 1080,
    height: 1350,
    key: `k${i}`,
  }));

describe("which post is next", () => {
  const posts = [
    post("a", { instagram: "approved", x: "approved" }, "approved"),
    post("b", { instagram: "changes", x: "to_review" }, "changes"),
    post("c", { instagram: "to_review" }),
  ];
  it("a post with any platform still to review needs the client, even when changes were asked", () => {
    expect(posts.map(needsReview)).toEqual([false, true, true]);
    expect(reviewedCount(posts)).toBe(1);
    expect(allReviewed(posts)).toBe(false);
  });
  it("starts at the first post still to review, and moves on after the current one, wrapping", () => {
    expect(startPost(posts)).toBe("b");
    expect(nextToReview(posts, "b")).toBe("c");
    expect(nextToReview(posts, "c")).toBe("b");
    expect(nextToReview([posts[0]], "a")).toBeNull();
  });
  it("all reviewed: every platform decided (changes count as decided)", () => {
    const done = [posts[0], post("b", { instagram: "changes", x: "approved" }, "changes")];
    expect(allReviewed(done)).toBe(true);
    expect(startPost(done)).toBe("a");
    expect(allReviewed([])).toBe(false);
  });
  it("the post on screen is black; the rest say their status", () => {
    expect(toneOf(posts[2], true)).toBe("current");
    expect(toneOf(posts[0], false)).toBe("approved");
    expect(toneOf(posts[1], false)).toBe("changes");
    expect(toneOf(posts[2], false)).toBe("waiting");
  });
});

describe("top bar lines", () => {
  it("link name, then the go-live days in ET", () => {
    const posts = [
      { goes_live_at: "2027-01-03T17:00:00Z" },
      { goes_live_at: "2026-12-28T17:00:00Z" },
      { goes_live_at: null },
    ];
    expect(datesLine(posts)).toBe("28 Dec to 3 Jan");
    expect(weekLine("Week 4", posts)).toBe("Week 4 · 28 Dec to 3 Jan");
    expect(datesLine([{ goes_live_at: "2026-12-28T17:00:00Z" }])).toBe("28 Dec");
    expect(weekLine("Week 4", [{ goes_live_at: null }])).toBe("Week 4");
  });
});

describe("the line under the title", () => {
  const p = { goes_live_at: "2026-12-28T17:00:00Z", thread: [] as unknown[] };
  it("day, time, platform: format, count", () => {
    expect(postMeta(p, "instagram", "carousel", img(6))).toBe(
      "Mon 28 Dec · 12 pm ET · Instagram: Carousel · 6 slides",
    );
    expect(postMeta(p, "facebook", "photos", img(4))).toBe(
      "Mon 28 Dec · 12 pm ET · Facebook: Photos · 4 images",
    );
    expect(postMeta({ ...p, thread: [1, 2] }, "x", "thread", img(1))).toBe(
      "Mon 28 Dec · 12 pm ET · X: Thread · 3 parts",
    );
    expect(postMeta(p, "linkedin", "image", img(1))).toBe(
      "Mon 28 Dec · 12 pm ET · LinkedIn: Image",
    );
    expect(postMeta({ goes_live_at: null, thread: [] }, "tiktok", "video", [])).toBe(
      "TikTok: Video",
    );
  });
});

describe("each phone's label (23c / 23d tabs)", () => {
  it("follows the platform and the format", () => {
    expect(viewText("instagram", "carousel", "feed")).toEqual({
      title: "In the feed",
      sub: "Caption stops at “more”",
    });
    expect(viewText("facebook", "photos", "profile")).toEqual({
      title: "On the page",
      sub: "Pinned under Posts",
    });
    expect(viewText("x", "thread", "feed").sub).toBe("First post of the thread");
    expect(viewText("x", "thread", "opened").title).toBe("Opened thread");
    expect(viewText("linkedin", "image", "profile").title).toBe("On the company page");
    expect(viewText("instagram", "story", "full").title).toBe("Full screen");
  });
});

describe("all done (23h)", () => {
  const note = (platform: ReviewPlatform | null, extra = {}) => ({
    platform,
    parent_id: null,
    current: true,
    author_kind: "client" as const,
    ...extra,
  });
  it("says what was decided, with the notes behind a change", () => {
    expect(
      doneLine({ ...post("a", { instagram: "approved", x: "approved" }), comments: [] }),
    ).toEqual({ text: "All 2 platforms approved", tone: "approved" });
    expect(doneLine({ ...post("a", { instagram: "approved" }), comments: [] }).text).toBe(
      "Approved",
    );
    expect(
      doneLine({
        ...post("a", { instagram: "changes", x: "approved" }, "changes"),
        comments: [
          note("instagram"),
          note(null),
          note("x"),
          note("instagram", { parent_id: "p" }),
          note("instagram", { current: false }),
          note("instagram", { author_kind: "team" }),
        ],
      }),
    ).toEqual({ text: "Changes asked on Instagram · 2 notes", tone: "changes" });
    expect(
      doneLine({ ...post("a", { instagram: "to_review", x: "approved" }), comments: [] }).text,
    ).toBe("1 of 2 to review");
  });
});

describe("the intro, once per link and device", () => {
  afterEach(() => window.localStorage.clear());
  it("remembers it was seen, keyed on the token's start only", () => {
    const token = "abcdefghijklmnopqrstuvwxyz0123456789";
    expect(introKey(token)).toBe("30reach.review.intro.abcdefghijklmnop");
    expect(introSeen(token)).toBe(false);
    markIntroSeen(token);
    expect(introSeen(token)).toBe(true);
    expect(introSeen("another-token-entirely")).toBe(false);
  });
  it("says how long it takes", () => {
    expect(introLength(4)).toBe("4 posts · about 5 min");
    expect(introLength(1)).toBe("1 post · about 1 min");
  });
});

describe("asking for a new link (23i)", () => {
  it("one email to both addresses, with the link's name in the subject", () => {
    expect(NEW_LINK_CONTACTS).toEqual([
      "fatima.noor@breakthirty.com",
      "hamza.shehzad@breakthirty.com",
    ]);
    expect(newLinkMailto("Week 4")).toBe(
      "mailto:fatima.noor@breakthirty.com,hamza.shehzad@breakthirty.com?subject=New%20review%20link%20please%3A%20Week%204",
    );
    expect(newLinkMailto(null)).toBe(
      "mailto:fatima.noor@breakthirty.com,hamza.shehzad@breakthirty.com?subject=New%20review%20link%20please",
    );
  });
});

describe("the guided tour (Polish round)", () => {
  afterEach(() => window.localStorage.clear());
  it("shows once per link on this device, apart from the intro", () => {
    const token = "t".repeat(43);
    expect(tourKey(token)).toBe(`30reach.review.tour.${"t".repeat(16)}`);
    expect(tourKey(token)).not.toBe(introKey(token));
    expect(tourSeen(token)).toBe(false);
    markIntroSeen(token);
    expect(tourSeen(token)).toBe(false);
    markTourSeen(token);
    expect(tourSeen(token)).toBe(true);
    expect(tourSeen("u".repeat(43))).toBe(false);
  });

  const screen = { width: 1440, height: 900 };
  const card = { width: 320, height: 180 };
  it("puts the card under the element when it fits, centred on it", () => {
    expect(placeTourCard({ top: 100, left: 500, width: 200, height: 40 }, card, screen)).toEqual({
      top: 152,
      left: 440,
      side: "below",
    });
  });
  it("above it when there's no room below", () => {
    expect(placeTourCard({ top: 780, left: 500, width: 200, height: 60 }, card, screen)).toEqual({
      top: 588,
      left: 440,
      side: "above",
    });
  });
  it("over its bottom edge when it fills the screen", () => {
    const out = placeTourCard({ top: 20, left: 0, width: 390, height: 860 }, card, {
      width: 390,
      height: 900,
    });
    expect(out.side).toBe("over");
    expect(out.top + card.height).toBeLessThanOrEqual(900 - 12);
  });
  it("stays inside the screen sideways", () => {
    expect(placeTourCard({ top: 100, left: 0, width: 40, height: 40 }, card, screen).left).toBe(12);
    expect(placeTourCard({ top: 100, left: 1420, width: 20, height: 40 }, card, screen).left).toBe(
      1440 - 320 - 12,
    );
  });
});
