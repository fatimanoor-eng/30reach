import { describe, expect, it } from "vitest";
import {
  bestFormat,
  bestTime,
  type BrandRef,
  filterPosts,
  type Filters,
  isStale,
  kpis,
  lastPulledLine,
  leaderboard,
  notPulledNote,
  type OverviewPost,
  formatName,
  postStats,
  topPosts,
  whatsNew,
} from "./metrics";

const PULL = "2026-11-17T20:00:00Z";
const brands: BrandRef[] = [
  { id: "hims", name: "Hims", initials: "Hi" },
  { id: "hers", name: "Hers", initials: "He" },
  { id: "ro", name: "Ro", initials: "Ro" },
];
let n = 0;
const post = (o: Partial<OverviewPost>): OverviewPost => ({
  id: `p${++n}`,
  competitor_id: "hims",
  platform: "instagram",
  external_id: `x${n}`,
  url: "https://example.com",
  posted_at: "2026-11-10T23:30:00Z", // Tue 10 Nov, 6:30 pm US Eastern
  format: "reel",
  caption: null,
  hashtags: [],
  likes: 100,
  comments: 10,
  views: null,
  shares: null,
  counts_hidden: false,
  thumbnail_path: null,
  ...o,
});
const all: Filters = { platform: "all", days: 30, brandIds: [] };

describe("filterPosts", () => {
  const posts = [
    post({ posted_at: "2026-11-15T12:00:00Z" }), // 2 days before the pull
    post({ posted_at: "2026-11-05T12:00:00Z" }), // 12 days before
    post({ posted_at: "2026-10-10T12:00:00Z" }), // outside 30 days
    post({ platform: "tiktok", competitor_id: "ro", posted_at: "2026-11-16T12:00:00Z" }),
    post({ platform: "linkedin", competitor_id: "hers", posted_at: "2026-11-14T12:00:00Z" }),
  ];
  it("counts back from the pull time; All includes LinkedIn", () => {
    expect(filterPosts(posts, all, PULL)).toHaveLength(4);
    expect(filterPosts(posts, { ...all, days: 7 }, PULL)).toHaveLength(3);
  });
  it("filters platform and brands", () => {
    expect(filterPosts(posts, { ...all, platform: "tiktok" }, PULL)).toHaveLength(1);
    expect(filterPosts(posts, { ...all, platform: "linkedin" }, PULL)).toHaveLength(1);
    expect(filterPosts(posts, { ...all, brandIds: ["ro"] }, PULL)).toHaveLength(1);
  });
});

describe("leaderboard", () => {
  const posts = [
    post({ competitor_id: "hims", likes: 300, comments: 0 }),
    post({ competitor_id: "hims", likes: 100, comments: 0 }),
    post({ competitor_id: "hers", likes: 50, comments: 50 }),
    post({ competitor_id: "hers", likes: 9999, comments: 9999, counts_hidden: true }), // ignored in averages
  ];
  const rows = leaderboard(posts, brands);

  it("sorts by avg engagement, shares add up, brands without posts last", () => {
    expect(rows.map((r) => [r.brand.name, r.rank])).toEqual([
      ["Hims", 1],
      ["Hers", 2],
      ["Ro", 3],
    ]);
    expect(rows[0]).toMatchObject({ posts: 2, avgLikes: 200, avgComments: 0, avgEngagement: 200 });
    expect(rows[1]).toMatchObject({ posts: 2, avgEngagement: 100 }); // hidden post counted, not averaged
    expect(rows[0].share + rows[1].share).toBeCloseTo(1);
    expect(rows[2]).toMatchObject({ posts: 0, share: 0, smallSample: false });
    expect(rows[0].smallSample).toBe(true); // 2 posts < 10
  });
});

describe("KPIs", () => {
  it("best format compares formats with ≥ 3 posts only", () => {
    const posts = [
      ...[200, 220, 240].map((likes) => post({ format: "reel", likes })), // avg 230
      ...[90, 90, 90].map((likes) => post({ format: "image", likes })), // avg 100
      post({ format: "carousel", likes: 5000 }), // 2 carousels → too few, ignored
      post({ format: "carousel", likes: 5000 }),
    ];
    expect(bestFormat(posts)).toEqual({
      label: "Best format",
      value: "Reels",
      caption: "2.3× the engagement of single images",
    });
  });

  it("only one format with ≥ 3 posts → compared with the other formats' typical post", () => {
    const posts = [
      ...[200, 220, 240].map((likes) => post({ format: "reel", likes })), // median 230
      post({ format: "image", likes: 40 }),
      post({ format: "carousel", likes: 90 }),
      post({ format: "video", likes: 70 }), // others: 50, 100, 80 → median 80
    ];
    expect(bestFormat(posts).caption).toBe("2.9× the engagement of other formats");
  });

  it("a viral post doesn't make a format best (median, audit 1 Dec #10)", () => {
    const posts = [
      ...[100, 110, 50_000].map((likes) => post({ format: "image", likes })), // mean 16.7K, median 120
      ...[300, 320, 340].map((likes) => post({ format: "reel", likes })), // median 330
    ];
    expect(bestFormat(posts).value).toBe("Reels");
  });

  it("never compares formats across platforms; names say which (audit 1 Dec #8)", () => {
    const fb = (likes: number) => post({ platform: "facebook", format: "carousel", likes });
    const fbVideo = (likes: number) => post({ platform: "facebook", format: "video", likes });
    const tt = (likes: number) => post({ platform: "tiktok", format: "video", likes });
    const ig = (likes: number) => post({ format: "image", likes });
    // TikTok videos are huge in raw numbers but have nothing on TikTok to beat; Facebook albums beat
    // Facebook videos 4×. Instagram images alone: no ratio.
    const k = bestFormat([
      ...[90_000, 95_000, 99_000].map(tt),
      ...[390, 400, 410].map(fb),
      ...[90, 100, 110].map(fbVideo),
      ...[50, 60, 70].map(ig),
    ]);
    expect(k.value).toBe("Albums (Facebook)");
    expect(k.caption).toBe("3.7× the engagement of videos on Facebook");
    // One platform: no platform in the name.
    expect(bestFormat([...[390, 400, 410].map(fb), ...[90, 100, 110].map(fbVideo)]).value).toBe(
      "Albums",
    );
  });

  it("too few posts to compare → no ratio; none with ≥ 3 → not enough", () => {
    const three = [200, 220, 240].map((likes) => post({ format: "reel", likes }));
    expect(bestFormat([...three, post({ format: "image" })]).caption).toBe("Based on 3 posts");
    expect(bestFormat([post({ format: "image" }), post({ format: "image" })]).value).toBe("—");
  });

  it("best time: weekday + day part in US Eastern, like the platform pages and Blip (polish #22)", () => {
    const posts = [
      post({ posted_at: "2026-11-10T23:30:00Z", likes: 500 }), // Tue 6:30 pm ET
      post({ posted_at: "2026-11-11T02:50:00Z", likes: 400 }), // Tue 9:50 pm ET (same evening)
      post({ posted_at: "2026-11-12T15:00:00Z", likes: 9000 }), // Thu 10 am — single post, ignored
    ];
    expect(bestTime(posts)).toMatchObject({
      value: "Tue evening",
      caption: "6–11 pm · US Eastern",
    });
    // A 1 am post is that day's night.
    const late = [
      post({ posted_at: "2026-11-11T06:00:00Z" }), // Wed 1 am ET
      post({ posted_at: "2026-11-11T06:30:00Z" }),
    ];
    expect(bestTime(late).value).toBe("Wed night");
  });

  it("all brands: combined + Most active; one brand: Posting rate", () => {
    const posts = [
      post({ competitor_id: "hims" }),
      post({ competitor_id: "hims" }),
      post({ competitor_id: "hers" }),
    ];
    const [tracked, , activity] = kpis(posts, brands, all);
    expect(tracked).toMatchObject({ value: "3", caption: "Across 3 brands, all platforms" });
    expect(activity).toMatchObject({
      label: "Most active",
      value: "Hims",
      caption: "2 posts, about 0.1 a day",
    });

    const one = kpis(posts.slice(0, 2), brands, { ...all, days: 7, brandIds: ["hims"] });
    expect(one[0].caption).toBe("Hims, all platforms");
    expect(one[2]).toEqual({
      label: "Posting rate",
      value: "0.3 a day",
      caption: "2 posts in 7 days",
    });

    const two = kpis(posts, brands, { ...all, platform: "instagram", brandIds: ["hims", "hers"] });
    expect(two[0].caption).toBe("Across 2 brands, Instagram");
  });
});

describe("top posts and stats", () => {
  it("ranks by likes + comments, not views", () => {
    const posts = [
      post({ id: "a", likes: 100, comments: 0 }),
      post({ id: "b", platform: "tiktok", likes: 50, comments: 10, views: 900_000 }),
      post({ id: "c", likes: 500, comments: 5 }),
    ];
    expect(topPosts(posts, 2).map((p) => p.id)).toEqual(["c", "a"]);
  });
  it("formats stats per platform", () => {
    expect(postStats(post({ likes: 18_412, comments: 1102 }))).toBe("18.4K likes · 1.1K comments");
    expect(postStats(post({ platform: "tiktok", views: 212_000, likes: 9800 }))).toBe(
      "212K views · 9.8K likes",
    );
    expect(postStats(post({ likes: 1, comments: 1 }))).toBe("1 like · 1 comment");
    // X (17g): views · likes · replies · reposts (reposts + quotes).
    expect(
      postStats(post({ platform: "x", views: 4100, likes: 120, comments: 8, shares: 1 })),
    ).toBe("4.1K\u00a0views · 120\u00a0likes · 8\u00a0replies · 1\u00a0repost");
    expect(postStats(post({ platform: "linkedin", likes: 1240, comments: 48, shares: 12 }))).toBe(
      "1.2K\u00a0reactions · 48\u00a0comments · 12\u00a0reposts",
    );
    expect(postStats(post({ platform: "linkedin", likes: 1, comments: 0, shares: 1 }))).toBe(
      "1\u00a0reaction · 0\u00a0comments · 1\u00a0repost",
    );
  });
  it("LinkedIn reposts never change the order", () => {
    const posts = [
      post({ id: "a", platform: "linkedin", likes: 100, comments: 0, shares: 5000 }),
      post({ id: "b", platform: "linkedin", likes: 200, comments: 0, shares: 0 }),
    ];
    expect(topPosts(posts, 2).map((p) => p.id)).toEqual(["b", "a"]);
  });
});

describe("LinkedIn formats", () => {
  it('names the new formats; LinkedIn-only images are "Images"', () => {
    const li = (format: OverviewPost["format"], likes = 100) =>
      post({ platform: "linkedin", format, likes });
    const k = bestFormat([
      ...[1, 2, 3].map(() => li("document", 900)),
      ...[1, 2, 3].map(() => li("text")),
    ]);
    expect([k.value, k.caption]).toEqual(["Documents", "8.3× the engagement of text posts"]);
    expect(bestFormat([1, 2, 3].map(() => li("image"))).value).toBe("Images");
    expect(bestFormat([1, 2, 3].map(() => li("article"))).value).toBe("Links");
    expect(bestFormat([1, 2, 3].map(() => li("poll"))).value).toBe("Polls");
    // Mixed platforms: each group keeps its own platform's name, with the platform.
    expect(
      bestFormat([
        ...[1, 2, 3].map(() => li("image")),
        ...[1, 2, 3].map(() => post({ format: "image" })),
      ]).value,
    ).toMatch(/^(Images \(LinkedIn\)|Single images \(Instagram\))$/);
  });
});

describe("stale data", () => {
  const now = Date.parse("2026-11-17T12:00:00Z");
  it("is stale after more than 7 days", () => {
    expect(isStale("2026-11-10T13:00:00Z", now)).toBe(false); // 6.96 days
    expect(isStale("2026-11-07T12:00:00Z", now)).toBe(true); // 10 days
  });
});

describe("whatsNew (05e)", () => {
  const PREV = "2026-11-06T20:00:00Z";
  const previous = [
    post({
      competitor_id: "hers",
      external_id: "old1",
      likes: 900,
      posted_at: "2026-11-01T12:00:00Z",
    }),
    post({
      competitor_id: "hims",
      external_id: "old2",
      likes: 100,
      posted_at: "2026-11-02T12:00:00Z",
      hashtags: ["glp1"],
    }),
  ];
  const latest = [
    post({
      competitor_id: "hers",
      external_id: "old1",
      likes: 900,
      posted_at: "2026-11-01T12:00:00Z",
    }),
    post({
      id: "n1",
      competitor_id: "hims",
      external_id: "new1",
      likes: 5000,
      posted_at: "2026-11-14T12:00:00Z",
      hashtags: ["dryjanuary", "glp1"],
    }),
    post({
      id: "n2",
      competitor_id: "hims",
      external_id: "new2",
      likes: 4000,
      posted_at: "2026-11-15T12:00:00Z",
      hashtags: ["dryjanuary"],
    }),
  ];
  const w = whatsNew(latest, previous, all, PULL, PREV, brands);

  it("finds new posts, the brand that moved to #1, and the new tag", () => {
    expect(w.newCount).toBe(2);
    expect([...w.newPostIds].sort()).toEqual(["n1", "n2"]);
    expect(w.rankDelta.get("hims")).toBe(1);
    expect(w.rankDelta.get("hers")).toBe(-1);
    expect(w.summary).toEqual(["2 new posts", "Hims moved up to #1", "new tag #dryjanuary"]);
  });
});

describe("Facebook (Slice 16b)", () => {
  it("post stats: views on videos / reels only, then reactions, comments, shares (kept together)", () => {
    const nb = "\u00a0";
    expect(
      postStats(
        post({
          platform: "facebook",
          format: "reel",
          views: 2771,
          likes: 12,
          comments: 3,
          shares: 3,
        }),
      ),
    ).toBe(`2.8K${nb}views · 12${nb}reactions · 3${nb}comments · 3${nb}shares`);
    expect(
      postStats(
        post({
          platform: "facebook",
          format: "article",
          views: null,
          likes: 1,
          comments: 0,
          shares: 4,
        }),
      ),
    ).toBe(`1${nb}reaction · 0${nb}comments · 4${nb}shares`);
  });
  it("albums: a group of only Facebook carousels is Albums; mixed stays Carousels", () => {
    const fb = post({ platform: "facebook", format: "carousel" });
    expect(formatName("carousel", [fb])).toBe("Albums");
    expect(formatName("carousel", [fb, post({ platform: "instagram", format: "carousel" })])).toBe(
      "Carousels",
    );
  });
});

describe("carried platforms (Slice 18b)", () => {
  const NOW = Date.parse("2026-11-25T12:00:00Z");
  const names = {
    instagram: "Instagram",
    tiktok: "TikTok",
    linkedin: "LinkedIn",
    facebook: "Facebook",
    x: "X",
    youtube: "YouTube",
  } as const;
  const f: Filters = { platform: "all", days: 30, brandIds: [] };

  it("the Last pulled line names carried platforms, and a carried page says its own pull", () => {
    expect(
      lastPulledLine({
        startedAt: "2026-11-25T10:00:00Z",
        carried: { tiktok: "2026-11-16T16:20:00Z", linkedin: "2026-11-16T16:20:00Z" },
        names,
        now: NOW,
      }),
    ).toMatchObject({
      // (the clock is in the machine's time zone)
      text: expect.stringMatching(/^Last pulled 25 Nov, \d\d:\d\d · TikTok, LinkedIn from 16 Nov$/),
      stale: true, // 16 Nov is 8 days ago: the oldest data shown decides
    });
    expect(
      lastPulledLine({
        startedAt: "2026-11-25T10:00:00Z",
        carried: { tiktok: "2026-11-20T16:20:00Z" },
        platform: "tiktok",
        names,
        now: NOW,
      }),
    ).toEqual({ text: "From the 20 Nov pull", stale: false });
    expect(
      lastPulledLine({
        startedAt: "2026-11-25T10:00:00Z",
        carried: { tiktok: "2026-11-16T16:20:00Z" },
        platform: "tiktok",
        names,
        now: NOW,
      }),
    ).toEqual({ text: "From the 16 Nov pull · 8 days ago", stale: true });
    expect(
      lastPulledLine({
        startedAt: "2026-11-25T10:00:00Z",
        carried: {},
        platform: "instagram",
        names,
        now: NOW,
      }),
    ).toMatchObject({
      text: expect.stringMatching(/^Last pulled 25 Nov, \d\d:\d\d$/),
      stale: false,
    });
  });

  it("a carried platform keeps its own 30-day window", () => {
    // Posted 20 Oct: outside 30 days before 25 Nov, inside 30 days before 16 Nov.
    const old = post({ platform: "tiktok", posted_at: "2026-10-20T10:00:00Z" });
    expect(filterPosts([old], f, "2026-11-25T10:00:00Z")).toHaveLength(0);
    expect(
      filterPosts([old], f, "2026-11-25T10:00:00Z", { tiktok: "2026-11-16T16:20:00Z" }),
    ).toHaveLength(1);
  });

  it("What's new compares only the pulled platforms", () => {
    const ig = post({ id: "ig-new", platform: "instagram", posted_at: "2026-11-24T10:00:00Z" });
    // TikTok carried: the copy in the latest pull isn't "new", even though it's not in the previous one.
    const tt = post({
      id: "tt",
      platform: "tiktok",
      external_id: "tt-1",
      posted_at: "2026-11-14T10:00:00Z",
    });
    const w = whatsNew([ig, tt], [], f, "2026-11-25T10:00:00Z", "2026-11-16T16:20:00Z", brands, {
      latest: { tiktok: "2026-11-16T16:20:00Z" },
    });
    expect([...w.newPostIds]).toEqual(["ig-new"]);
    expect(w.notPulled).toEqual(["tiktok"]);
    expect(notPulledNote(["tiktok", "linkedin"])).toBe(
      "TikTok and LinkedIn weren’t pulled this time, so they aren’t compared.",
    );
    expect(notPulledNote(["youtube"])).toBe(
      "YouTube wasn’t pulled this time, so it isn’t compared.",
    );
  });
});

describe("audit 1 Dec: the typical post, All without pooling, arrows by sort", () => {
  const at = (day: number) => `2026-11-${String(day).padStart(2, "0")}T12:00:00Z`;
  const f: Filters = { platform: "all", days: 30, brandIds: [] };
  const two = brands.slice(0, 2); // Hims, Hers

  it("#10 ranks by the median post and tags a brand that's mostly one viral post", () => {
    const posts = [
      ...[100, 120, 50_000].map((likes) => post({ competitor_id: "hims", likes, comments: 0 })),
      ...[400, 420, 440].map((likes) => post({ competitor_id: "hers", likes, comments: 0 })),
    ];
    const rows = leaderboard(posts, two, { platform: "instagram" });
    expect(rows.map((r) => r.brand.id)).toEqual(["hers", "hims"]);
    expect(rows[1]).toMatchObject({ typicalEngagement: 120, viral: true });
    expect(rows[1].avgEngagement).toBeCloseTo(16_740); // kept for the tooltip
    expect(rows[0].viral).toBe(false);
  });

  it("#9 on All: each post against the typical post on its platform; followers never summed", () => {
    // Hims is big on TikTok only because TikTok numbers are big; on its own platform it's average.
    const posts = [
      ...[10_000, 10_000, 10_000].map((likes) =>
        post({ competitor_id: "hims", platform: "tiktok", likes, comments: 0 }),
      ),
      ...[20_000, 20_000, 20_000].map((likes) =>
        post({ competitor_id: "ro", platform: "tiktok", likes, comments: 0 }),
      ),
      ...[300, 300, 300].map((likes) => post({ competitor_id: "hers", likes, comments: 0 })),
      ...[100, 100, 100].map((likes) => post({ competitor_id: "ro", likes, comments: 0 })),
    ];
    const followers = new Map([
      [
        "hims",
        { tiktok: { count: 1_000_000, delta: 5 }, instagram: { count: 50_000, delta: null } },
      ],
    ]);
    const rows = leaderboard(posts, brands, { followers });
    // Typical: TikTok 15K (median of 10K×3, 20K×3), Instagram 200 (median of 300×3, 100×3).
    expect(rows.map((r) => [r.brand.id, r.relative])).toEqual(
      [
        ["hers", 1.5],
        ["ro", 0.92],
        ["hims", 2 / 3],
      ].map(([id, v]) => [id, expect.closeTo(v as number, 2)]),
    );
    const hims = rows.find((r) => r.brand.id === "hims")!;
    expect(hims.followers).toEqual({ count: null, delta: null });
    expect(hims.followersBy).toEqual({ tiktok: 1_000_000, instagram: 50_000 });
    expect(rows.reduce((a, r) => a + r.share, 0)).toBeCloseTo(1);
  });

  it("#9 the baseline is every brand in view, also when pills narrow the board", () => {
    const posts = [
      ...[100, 100, 100].map((likes) => post({ competitor_id: "hims", likes, comments: 0 })),
      ...[300, 300, 300].map((likes) => post({ competitor_id: "hers", likes, comments: 0 })),
    ];
    const picked = posts.filter((p) => p.competitor_id === "hims");
    const [row] = leaderboard(picked, [brands[0]], { baseline: posts });
    expect(row.relative).toBeCloseTo(0.5); // vs the typical post of both brands (200)
  });

  it("#11 arrows follow the sort; a method change alone never moves anyone", () => {
    // Previous pull: Hims had one viral post (mean 33K vs Hers 500): under the OLD mean rule Hims was #1,
    // under the new median rule Hers was #1 then and now: no arrow.
    const prev = [
      ...[100, 120, 100_000].map((likes, i) =>
        post({ competitor_id: "hims", external_id: `h${i}`, likes, comments: 0, posted_at: at(5) }),
      ),
      ...[500, 500, 500].map((likes, i) =>
        post({ competitor_id: "hers", external_id: `e${i}`, likes, comments: 0, posted_at: at(5) }),
      ),
    ];
    const now = prev.map((p) => ({ ...p }));
    const followers = new Map([
      ["hims", { instagram: { count: 1_000, delta: null } }],
      ["hers", { instagram: { count: 100_000, delta: null } }],
    ]);
    const w = whatsNew(now, prev, f, PULL, "2026-11-16T12:00:00Z", two, {}, followers);
    expect(w.rankDeltaBy.engagement.size).toBe(0);
    expect(w.rankDeltaBy.rate.size).toBe(0);

    // Now Hers drops on engagement but Hims' rate (small account) stays first: arrows differ by sort.
    const later = [
      ...prev.filter((p) => p.competitor_id === "hims"),
      ...[50, 50, 50].map((likes, i) =>
        post({ competitor_id: "hers", external_id: `e${i}`, likes, comments: 0, posted_at: at(5) }),
      ),
    ];
    const w2 = whatsNew(later, prev, f, PULL, "2026-11-16T12:00:00Z", two, {}, followers);
    expect(w2.rankDeltaBy.engagement.get("hims")).toBe(1);
    expect(w2.rankDeltaBy.rate.size).toBe(0);
  });
});
