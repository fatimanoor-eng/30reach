import { describe, expect, it } from "vitest";
import {
  authorLine,
  type CommunityPost,
  filterByPlatform,
  filterByTerm,
  foundViaLine,
  lastRunLine,
  panelTitle,
  platformOptions,
  postAge,
  sortPosts,
  statusCounts,
  termCounts,
  weekStart,
  weekTally,
} from "./community-feed";
import type { WatchTerm } from "./community-rules";

// Tuesday 8 Dec 2026, 14:00 local
const NOW = new Date(2026, 11, 8, 14, 0);
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

const post = (over: Partial<CommunityPost>): CommunityPost => ({
  id: "p",
  platform: "instagram",
  url: "https://example.com/p",
  author: "person_one",
  author_name: "Person One",
  community: null,
  title: "",
  body: "A caption",
  likes: 10,
  comments: 2,
  posted_at: hoursAgo(2),
  thumb_path: null,
  found_via: ["#tagone"],
  first_found_at: hoursAgo(1),
  status: "new",
  status_by: null,
  status_at: null,
  draft: null,
  comment_text: null,
  reply_url: null,
  highlight: false,
  outcome: null,
  shot_path: null,
  ...over,
});

const terms: WatchTerm[] = [
  { id: "t1", platform: "instagram", kind: "hashtag", term: "tagone" },
  { id: "t2", platform: "reddit", kind: "subreddit", term: "SubOne" },
  { id: "t3", platform: "x", kind: "search", term: "a phrase" },
];

describe("chips and tabs", () => {
  const posts = [
    post({ id: "a" }),
    post({ id: "b", status: "commented", found_via: ["#TagOne"] }),
    post({ id: "c", platform: "reddit", found_via: ["r/subone"], status: "skipped" }),
    post({ id: "d", platform: "x", found_via: ['"a phrase"', "#tagone"] }),
  ];

  it("counts every status per term (labels match case-insensitively, platform too)", () => {
    const { all, byTerm } = termCounts(posts, terms);
    expect(all).toBe(4);
    expect(Object.fromEntries(byTerm)).toEqual({ t1: 2, t2: 1, t3: 1 });
  });

  it("filters by a term, then counts the tabs", () => {
    expect(filterByTerm(posts, terms, "t1").map((p) => p.id)).toEqual(["a", "b"]);
    expect(filterByTerm(posts, terms, "gone").length).toBe(4);
    expect(statusCounts(posts)).toEqual({ new: 2, commented: 1, skipped: 1 });
  });

  it("Newest and Top", () => {
    const list = [
      post({ id: "old", posted_at: hoursAgo(30), likes: 900 }),
      post({ id: "new", posted_at: hoursAgo(1), likes: 3 }),
      post({
        id: "none",
        posted_at: null,
        first_found_at: hoursAgo(5),
        likes: null,
        comments: null,
      }),
    ];
    expect(sortPosts(list, "newest").map((p) => p.id)).toEqual(["new", "none", "old"]);
    expect(sortPosts(list, "top").map((p) => p.id)).toEqual(["old", "new", "none"]);
  });
});

describe("words", () => {
  it("post age like 21a", () => {
    expect(postAge(hoursAgo(0.1), NOW)).toBe("6 min");
    expect(postAge(hoursAgo(2), NOW)).toBe("2 h");
    expect(postAge(hoursAgo(26), NOW)).toBe("1 d");
    expect(postAge(new Date(2026, 10, 20).toISOString(), NOW)).toBe("20 Nov");
    expect(postAge(null, NOW)).toBe("");
  });

  it("author and panel lines", () => {
    expect(authorLine(post({}))).toBe("@person_one");
    const rd = post({ platform: "reddit", author: "someone", community: "SubOne" });
    expect(authorLine(rd)).toBe("r/SubOne · u/someone");
    expect(panelTitle(rd)).toBe("u/someone in r/SubOne");
    expect(panelTitle(post({ platform: "x" }))).toBe("@person_one on X");
    expect(authorLine(post({ author: "", author_name: "" }))).toBe("Instagram");
  });

  it("found via and the footer", () => {
    expect(foundViaLine(["#a", "r/b"])).toBe("Found via #a, r/b");
    expect(foundViaLine([])).toBe("");
    expect(
      lastRunLine(
        {
          status: "done",
          found: 18,
          credits_used: 8,
          finished_at: new Date(2026, 11, 8, 14, 20).toISOString(),
        },
        NOW,
      ),
    ).toBe("Last found 8 Dec, 14:20 · 8 credits");
    expect(lastRunLine(null, NOW)).toBe("");
  });
});

describe("this week", () => {
  it("starts on Monday", () => {
    expect(weekStart(NOW)).toEqual(new Date(2026, 11, 7));
    expect(weekStart(new Date(2026, 11, 13, 23))).toEqual(new Date(2026, 11, 7)); // Sunday
  });

  it("counts comments and skips per person since Monday", () => {
    const t = weekTally(
      [
        post({ status: "commented", status_by: "u1", status_at: hoursAgo(1) }),
        post({ status: "commented", status_by: "u2", status_at: hoursAgo(3) }),
        post({ status: "commented", status_by: "u2", status_at: hoursAgo(4) }),
        post({ status: "skipped", status_by: "u1", status_at: hoursAgo(5) }),
        post({ status: "commented", status_by: "u1", status_at: hoursAgo(72) }), // last week
        post({}),
      ],
      NOW,
    );
    expect(t).toEqual({
      comments: 3,
      skipped: 1,
      people: [
        { id: "u2", comments: 2, skipped: 0 },
        { id: "u1", comments: 1, skipped: 1 },
      ],
    });
  });
});

describe("platform filter (9 Dec)", () => {
  it("All, then each watched platform or one with posts, counted in the open tab", () => {
    const posts = [
      post({ id: "i1" }),
      post({ id: "r1", platform: "reddit" }),
      post({ id: "i2", status: "skipped" }),
    ];
    const opts = platformOptions(posts, [{ platform: "instagram" }, { platform: "x" }], "new");
    expect(opts).toEqual([
      { value: "all", count: 2 },
      { value: "instagram", count: 1 },
      { value: "reddit", count: 1 },
      { value: "x", count: 0 },
    ]);
    expect(filterByPlatform(posts, "reddit").map((p) => p.id)).toEqual(["r1"]);
    expect(filterByPlatform(posts, "all")).toHaveLength(3);
  });
});
