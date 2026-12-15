import { describe, expect, it } from "vitest";
import {
  type ApprovedRow,
  GRID_SIZE,
  type GridDb,
  type GridQuery,
  loadGridData,
  pickApproved,
  pickSelfPosts,
  profileGrid,
  pulledAtFor,
  type SelfPostRow,
} from "./profile-grid";

const self = (id: string, posted_at: string | null, external_id = id): SelfPostRow => ({
  id,
  external_id,
  posted_at,
  caption: null,
  format: "image",
  thumbnail_path: `c/p/${id}.webp`,
});

describe("pickSelfPosts (Round F)", () => {
  it("newest first, undated last, no external id twice (the 2 kept pulls), at most 12", () => {
    const rows = [
      self("a", "2026-12-01T10:00:00Z"),
      self("b", null),
      self("c", "2026-12-10T10:00:00Z"),
      self("c2", "2026-12-10T10:00:00Z", "c"),
      ...Array.from({ length: 20 }, (_, n) => self(`old${n}`, `2026-11-0${(n % 9) + 1}T00:00:00Z`)),
    ];
    const out = pickSelfPosts(rows);
    expect(out).toHaveLength(GRID_SIZE);
    expect(out[0].id).toBe("c");
    expect(out[1].id).toBe("a");
    expect(out.filter((r) => r.external_id === "c")).toHaveLength(1);
    expect(out.some((r) => r.id === "b")).toBe(false);
    expect(pickSelfPosts([self("x", null)])[0].id).toBe("x");
  });
});

describe("pulledAtFor", () => {
  it("a carried platform keeps its first date; else when the pull finished (or started)", () => {
    const pull = {
      started_at: "2026-12-10T09:00:00Z",
      finished_at: "2026-12-10T09:05:00Z",
      carried: { tiktok: "2026-12-01T09:00:00Z" },
    };
    expect(pulledAtFor(pull, "tiktok")).toBe("2026-12-01T09:00:00Z");
    expect(pulledAtFor(pull, "instagram")).toBe("2026-12-10T09:05:00Z");
    expect(pulledAtFor({ ...pull, finished_at: null, carried: null }, "x")).toBe(
      "2026-12-10T09:00:00Z",
    );
  });
});

describe("pickApproved (Round F: only approved versions of this platform)", () => {
  const row = (o: Partial<ApprovedRow>): ApprovedRow => ({
    post_id: "p",
    link_id: "L2",
    kind: "post",
    platform: "instagram",
    status: "approved",
    goes_live_at: "2026-12-20T17:00:00Z",
    ...o,
  });
  it("drops other platforms, to review / changes, profile items, undated, this link, and what the pull has", () => {
    const rows = [
      row({ post_id: "ok" }),
      row({ post_id: "fb", platform: "facebook" }),
      row({ post_id: "waiting", status: "to_review" }),
      row({ post_id: "changes", status: "changes" }),
      row({ post_id: "profile", kind: "profile" }),
      row({ post_id: "undated", goes_live_at: null }),
      row({ post_id: "here", link_id: "L1" }),
      row({ post_id: "old", goes_live_at: "2026-12-05T17:00:00Z" }),
      row({ post_id: "no-link", link_id: null, goes_live_at: "2026-12-21T17:00:00Z" }),
    ];
    const out = pickApproved(rows, {
      platform: "instagram",
      excludeLink: "L1",
      pulledAt: "2026-12-10T00:00:00Z",
    });
    expect(out.map((r) => r.post_id)).toEqual(["no-link", "ok"]);
  });
  it("no pull yet: every approved one; capped", () => {
    const rows = Array.from({ length: 30 }, (_, n) =>
      row({
        post_id: `p${n}`,
        goes_live_at: `2026-12-${String(n + 1).padStart(2, "0")}T17:00:00Z`,
      }),
    );
    const out = pickApproved(rows, { platform: "instagram", cap: 5 });
    expect(out.map((r) => r.post_id)).toEqual(["p29", "p28", "p27", "p26", "p25"]);
  });
});

describe("profileGrid (Round F: order and the On <date> / After all switch)", () => {
  const item = (key: string, date: string | null) => ({ key, date, media: key, caption: "" });
  const current = item("this", "2026-12-28T17:00:00Z");
  const link = [
    { ...item("l-before-ok", "2026-12-27T17:00:00Z"), approved: true },
    { ...item("l-before-waiting", "2026-12-26T17:00:00Z"), approved: false },
    { ...item("l-after", "2027-01-02T17:00:00Z"), approved: false },
  ];
  const approved = [
    item("a-before", "2026-12-24T17:00:00Z"),
    item("a-late", "2026-12-30T17:00:00Z"),
  ];
  const real = [item("r1", "2026-12-12T17:00:00Z"), item("r2", "2026-12-09T17:00:00Z")];

  it("On: this post first, then approved posts going live before it and the pulled ones, newest first", () => {
    const { items, fill } = profileGrid({ current, link, approved, real, mode: "on" });
    expect(items.map((t) => t.key)).toEqual(["this", "l-before-ok", "a-before", "r1", "r2"]);
    expect(items[0].source).toBe("this");
    expect(fill).toBe(0);
  });

  it("After all: every link post and approved ones up to the link's last day; this post where it falls", () => {
    const { items } = profileGrid({ current, link, approved, real, mode: "after" });
    expect(items.map((t) => t.key)).toEqual([
      "l-after",
      "a-late",
      "this",
      "l-before-ok",
      "l-before-waiting",
      "a-before",
      "r1",
      "r2",
    ]);
  });

  it("ties: this post, then the link, then approved, then pulled", () => {
    const d = "2026-12-20T17:00:00Z";
    const { items } = profileGrid({
      current: item("this", "2026-12-28T17:00:00Z"),
      link: [{ ...item("l", d), approved: true }],
      approved: [item("a", d)],
      real: [item("r", d)],
      mode: "on",
    });
    expect(items.map((t) => t.key)).toEqual(["this", "l", "a", "r"]);
  });

  it("no post twice (an approved post also passed from the link keeps its first place)", () => {
    const { items } = profileGrid({
      current,
      link: [{ ...item("dup", "2026-12-27T17:00:00Z"), approved: true }],
      approved: [item("dup", "2026-12-27T17:00:00Z"), item("this", "2026-12-01T00:00:00Z")],
      real: [],
      mode: "on",
    });
    expect(items.map((t) => t.key)).toEqual(["this", "dup"]);
    expect(items[1].source).toBe("link");
  });

  it("at most 12, and this post always stays (even far down After all)", () => {
    const many = Array.from({ length: 20 }, (_, n) =>
      item(`r${n}`, `2026-11-${String(n + 1).padStart(2, "0")}T00:00:00Z`),
    );
    expect(
      profileGrid({ current, link: [], approved: [], real: many, mode: "on" }).items,
    ).toHaveLength(12);
    const later = Array.from({ length: 15 }, (_, n) => ({
      ...item(`l${n}`, `2027-01-${String(n + 1).padStart(2, "0")}T17:00:00Z`),
      approved: false,
    }));
    const { items } = profileGrid({ current, link: later, approved: [], real: [], mode: "after" });
    expect(items).toHaveLength(12);
    expect(items[11].key).toBe("this");
  });

  it("grey tiles only when nothing real is shown", () => {
    expect(profileGrid({ current, link: [], approved: [], real: [], mode: "on" }).fill).toBe(11);
    // After all with only unapproved link posts: still nothing real.
    expect(profileGrid({ current, link, approved: [], real: [], mode: "after" }).fill).toBe(8);
    // On with an approved link post going live before: real enough, no grey.
    expect(profileGrid({ current, link, approved: [], real: [], mode: "on" }).fill).toBe(0);
    // Approved posts exist but all go live later than this one: none shown on its day → grey.
    expect(
      profileGrid({
        current,
        link: [],
        approved: [item("late", "2027-02-01T00:00:00Z")],
        real: [],
        mode: "on",
      }).fill,
    ).toBe(11);
  });

  it("this post without a date reads as now", () => {
    const now = Date.parse("2026-12-15T12:00:00Z");
    const { items } = profileGrid({
      current: item("this", null),
      link: [],
      approved: [item("past", "2026-12-14T00:00:00Z"), item("future", "2026-12-16T00:00:00Z")],
      real: [],
      mode: "on",
      now,
    });
    expect(items.map((t) => t.key)).toEqual(["this", "past"]);
  });
});

/** A fake database: records each query's table and filters, answers from `data` by table. */
function fakeDb(data: Record<string, unknown[]>) {
  const calls: { table: string; filters: [string, string, unknown][] }[] = [];
  const db: GridDb = {
    from(table) {
      const call = { table, filters: [] as [string, string, unknown][] };
      calls.push(call);
      const q: GridQuery = {
        select: () => q,
        eq: (c, v) => (call.filters.push(["eq", c, v]), q),
        in: (c, v) => (call.filters.push(["in", c, v]), q),
        order: () => q,
        limit: () => q,
        then: (ok, bad) => Promise.resolve({ data: data[table] ?? [], error: null }).then(ok, bad),
      };
      return q;
    },
  };
  return { db, calls };
}
const sign = async (bucket: string, paths: string[]) =>
  new Map(paths.map((p) => [p, `https://signed/${bucket}/${p}`]));

describe("loadGridData (Round F: what review-public and the team read)", () => {
  const version = (o: {
    id: string;
    link: string | null;
    status?: string;
    live?: string | null;
  }) => ({
    platform: "instagram",
    status: o.status ?? "approved",
    format: "post",
    caption: null,
    media: null,
    post: {
      id: o.id,
      review_link_id: o.link,
      kind: "post",
      goes_live_at: o.live === undefined ? "2026-12-20T17:00:00Z" : o.live,
      caption: `caption ${o.id}`,
      media: [{ path: `c1/${o.id}/1.jpg`, type: "image", width: 1080, height: 1350 }],
    },
  });

  it("every query is scoped to the client; only its is_self row; only approved versions of the platform", async () => {
    const { db, calls } = fakeDb({
      competitors: [{ id: "self1" }],
      pulls: [
        {
          id: "pull1",
          started_at: "2026-12-10T09:00:00Z",
          finished_at: "2026-12-10T09:05:00Z",
          carried: {},
        },
      ],
      posts: [self("p1", "2026-12-08T10:00:00Z"), self("p2", "2026-12-09T10:00:00Z")],
      pull_tasks: [{ followers: 1248 }],
      review_versions: [
        version({ id: "other-link", link: "L2" }),
        version({ id: "this-link", link: "L1" }),
      ],
    });
    const out = await loadGridData(db, sign, {
      clientId: "c1",
      platform: "instagram",
      excludeLink: "L1",
    });

    for (const c of calls.filter((c) => c.table !== "pull_tasks"))
      expect(c.filters).toContainEqual(["eq", "client_id", "c1"]);
    const tasks = calls.find((c) => c.table === "pull_tasks")!;
    expect(tasks.filters).toEqual(
      expect.arrayContaining([
        ["eq", "pull_id", "pull1"],
        ["eq", "competitor_id", "self1"],
      ]),
    );
    expect(calls.find((c) => c.table === "competitors")!.filters).toContainEqual([
      "eq",
      "is_self",
      true,
    ]);
    expect(calls.find((c) => c.table === "posts")!.filters).toEqual(
      expect.arrayContaining([
        ["eq", "competitor_id", "self1"],
        ["eq", "pull_id", "pull1"],
        ["eq", "platform", "instagram"],
        ["eq", "hidden", false],
      ]),
    );
    expect(calls.find((c) => c.table === "pulls")!.filters).toContainEqual([
      "in",
      "status",
      ["done", "partial"],
    ]);
    expect(calls.find((c) => c.table === "review_versions")!.filters).toEqual(
      expect.arrayContaining([
        ["eq", "status", "approved"],
        ["eq", "platform", "instagram"],
      ]),
    );

    expect(out.followers).toBe(1248);
    expect(out.pulled_at).toBe("2026-12-10T09:05:00Z");
    expect(out.real.map((t) => t.key)).toEqual(["real:p2", "real:p1"]);
    expect(out.real[0].media?.url).toBe("https://signed/post-thumbs/c/p/p2.webp");
    expect(out.approved.map((t) => t.key)).toEqual(["other-link"]);
    expect(out.approved[0].media?.url).toBe("https://signed/review-media/c1/other-link/1.jpg");
    expect(out.approved[0].caption).toBe("caption other-link");
  });

  it("no own accounts or no pull: no pulled posts, no followers, approved Review posts still come", async () => {
    const { db, calls } = fakeDb({
      competitors: [],
      pulls: [],
      review_versions: [
        version({ id: "a", link: "L2" }),
        version({ id: "waiting", link: "L2", status: "to_review" }),
      ],
    });
    const out = await loadGridData(db, sign, {
      clientId: "c1",
      platform: "instagram",
      excludeLink: null,
    });
    expect(calls.some((c) => c.table === "posts")).toBe(false);
    expect(out).toMatchObject({ pulled_at: null, followers: null, real: [] });
    expect(out.approved.map((t) => t.key)).toEqual(["a"]);
  });

  it("a failed query fails the whole load (the page shows grey tiles, not half a grid)", async () => {
    const db: GridDb = {
      from() {
        const q: GridQuery = {
          select: () => q,
          eq: () => q,
          in: () => q,
          order: () => q,
          limit: () => q,
          then: (ok, bad) => Promise.resolve({ data: null, error: { message: "x" } }).then(ok, bad),
        };
        return q;
      },
    };
    await expect(
      loadGridData(db, sign, { clientId: "c1", platform: "x", excludeLink: null }),
    ).rejects.toThrow();
  });
});
