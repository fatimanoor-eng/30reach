import { describe, expect, it } from "vitest";
import {
  agoLabel,
  bannerFor,
  cardTitle,
  datesLine,
  draftsLine,
  inTab,
  lastFromClient,
  lastFromClientLabel,
  linkRows,
  matches,
  newestClientNote,
  openedLine,
  postsOfLink,
  progress,
  type SummaryComment,
  type SummaryLink,
  type SummaryPost,
  sortRows,
  statusLabel,
  tabCounts,
  unlinked,
  unseen,
  unseenNotesOn,
} from "./link-summary";

const NOW = Date.parse("2026-12-30T17:00:00Z");
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

const link = (id: string, over: Partial<SummaryLink> = {}): SummaryLink => ({
  id,
  name: id,
  created_at: "2026-12-20T10:00:00Z",
  expires_at: "2027-01-08T04:59:00Z",
  revoked_at: null,
  client_opened_at: null,
  client_opened_name: null,
  ...over,
});
const post = (id: string, over: Partial<SummaryPost> = {}): SummaryPost => ({
  id,
  review_link_id: "week-4",
  status: "in_review",
  sent_at: "2026-12-20T13:00:00Z",
  client_status: "waiting",
  decided_by_name: null,
  decided_at: null,
  goes_live_at: null,
  title: null,
  caption: "",
  created_at: "2026-12-20T12:00:00Z",
  ...over,
});
const note = (id: string, postId: string, at: string, over: Partial<SummaryComment> = {}) => ({
  id,
  post_id: postId,
  author_kind: "client" as const,
  author_name: "Doug",
  body: "Could the gold word say appetite?",
  created_at: at,
  ...over,
});

describe("a link's posts and dates", () => {
  it("orders posts by when they go live, undated last", () => {
    const posts = [
      post("c"),
      post("b", { goes_live_at: "2027-01-01T17:00:00Z" }),
      post("a", { goes_live_at: "2026-12-28T17:00:00Z" }),
      post("x", { review_link_id: "other" }),
    ];
    expect(postsOfLink(posts, "week-4").map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("says the dates, then how many posts", () => {
    expect(
      datesLine([
        { goes_live_at: "2027-01-03T17:00:00Z" },
        { goes_live_at: "2026-12-28T17:00:00Z" },
        { goes_live_at: null },
        { goes_live_at: "2026-12-30T17:00:00Z" },
      ]),
    ).toBe("28 Dec to 3 Jan · 4 posts");
    expect(datesLine([{ goes_live_at: "2026-12-28T17:00:00Z" }])).toBe("28 Dec · 1 post");
    expect(datesLine([{ goes_live_at: null }, { goes_live_at: null }])).toBe("2 posts");
    expect(datesLine([])).toBe("0 posts");
  });
});

describe("progress", () => {
  it("counts the posts in review: approved, then changes, then waiting", () => {
    const p = progress([
      post("a", { client_status: "approved" }),
      post("b", { client_status: "waiting" }),
      post("c", { client_status: "changes" }),
      post("d", { client_status: "approved" }),
      post("e", { status: "draft", client_status: "waiting" }),
    ]);
    expect(p).toMatchObject({ total: 4, approved: 2, changes: 1, waiting: 1 });
    expect(p.segments).toEqual(["approved", "approved", "changes", "waiting"]);
    expect(p.label).toBe("2 of 4 approved");
  });

  it("says All approved, 0 of N, and nothing when no post is in review", () => {
    expect(progress([post("a", { client_status: "approved" })]).label).toBe("All approved");
    expect(progress([post("a"), post("b")]).label).toBe("0 of 2 approved");
    expect(progress([post("a", { status: "draft" })]).label).toBe("");
  });

  it("leaves out posts not sent to the client yet (Round C)", () => {
    const p = progress([post("a", { client_status: "approved" }), post("b", { sent_at: null })]);
    expect(p).toMatchObject({ total: 1, label: "All approved" });
  });
});

describe("needs you", () => {
  const posts = [
    post("p1", { client_status: "changes", decided_by_name: "Doug", decided_at: hoursAgo(3) }),
    post("p2"),
  ];
  const comments = [
    note("n1", "p1", hoursAgo(3)),
    note("n2", "p2", hoursAgo(2)),
    note("t1", "p2", hoursAgo(1), { author_kind: "team", author_name: "Fatima" }),
  ];

  it("counts client notes and change requests since I last opened each post", () => {
    expect(unseen(posts, comments, new Map())).toEqual({
      notes: 2,
      changes: 1,
      latest: { name: "Doug", at: hoursAgo(2) },
    });
    // I opened p1 after Doug's note and decision: only p2's note is new.
    expect(unseen(posts, comments, new Map([["p1", hoursAgo(1)]]))).toEqual({
      notes: 1,
      changes: 0,
      latest: { name: "Doug", at: hoursAgo(2) },
    });
    // My own team's replies never count.
    expect(
      unseen(
        posts,
        comments,
        new Map([
          ["p1", hoursAgo(1)],
          ["p2", hoursAgo(1.5)],
        ]),
      ),
    ).toEqual({ notes: 0, changes: 0, latest: null });
  });

  it("doesn't count approvals", () => {
    const approved = [
      post("p1", { client_status: "approved", decided_by_name: "Doug", decided_at: hoursAgo(1) }),
    ];
    expect(unseen(approved, [], new Map()).changes).toBe(0);
  });

  it("counts a card's unseen notes and finds its newest client note", () => {
    expect(unseenNotesOn("p2", comments, new Map())).toBe(1);
    expect(unseenNotesOn("p2", comments, new Map([["p2", hoursAgo(1)]]))).toBe(0);
    expect(newestClientNote("p2", comments)?.id).toBe("n2");
    expect(newestClientNote("nope", comments)).toBeNull();
  });
});

describe("last from client", () => {
  const posts = [
    post("p1", { client_status: "approved", decided_by_name: "Doug", decided_at: hoursAgo(5) }),
  ];

  it("is the newest note or decision, else the open, else never", () => {
    expect(lastFromClient(link("l"), posts, [note("n", "p1", hoursAgo(2))])).toEqual({
      kind: "acted",
      name: "Doug",
      at: hoursAgo(2),
    });
    expect(lastFromClient(link("l"), posts, [])).toEqual({
      kind: "acted",
      name: "Doug",
      at: hoursAgo(5),
    });
    expect(
      lastFromClient(
        link("l", { client_opened_at: hoursAgo(2), client_opened_name: "Doug" }),
        [post("p")],
        [],
      ),
    ).toEqual({ kind: "opened", name: "Doug", at: hoursAgo(2) });
    expect(lastFromClient(link("l"), [post("p")], [])).toEqual({ kind: "never" });
  });

  it("puts it in words", () => {
    expect(lastFromClientLabel({ kind: "acted", name: "Doug", at: hoursAgo(2) }, NOW)).toBe(
      "Doug · 2 h ago",
    );
    expect(lastFromClientLabel({ kind: "opened", name: "Doug", at: hoursAgo(2) }, NOW)).toBe(
      "Doug · opened 2 h ago",
    );
    expect(lastFromClientLabel({ kind: "opened", name: null, at: hoursAgo(2) }, NOW)).toBe(
      "Opened · 2 h ago",
    );
    expect(lastFromClientLabel({ kind: "never" }, NOW)).toBe("Not opened yet");
  });

  it("says when it was opened, on the link's page", () => {
    expect(
      openedLine(link("l", { client_opened_at: hoursAgo(2), client_opened_name: "Doug" }), NOW),
    ).toBe("Doug opened it 2 h ago");
    expect(openedLine(link("l", { client_opened_at: hoursAgo(2) }), NOW)).toBe(
      "The client opened it 2 h ago",
    );
    expect(openedLine(link("l"), NOW)).toBe("Not opened yet");
  });

  it("says how long ago", () => {
    expect(agoLabel(new Date(NOW - 30_000).toISOString(), NOW)).toBe("just now");
    expect(agoLabel(new Date(NOW - 20 * 60_000).toISOString(), NOW)).toBe("20 min ago");
    expect(agoLabel(hoursAgo(26), NOW)).toBe("yesterday");
    expect(agoLabel(hoursAgo(80), NOW)).toBe("3 d ago");
    expect(agoLabel("2026-12-01T17:00:00Z", NOW)).toBe("1 Dec");
  });
});

describe("the links list", () => {
  const links = [
    link("week-3", { created_at: "2026-12-13T10:00:00Z" }),
    link("week-4", { created_at: "2026-12-20T10:00:00Z" }),
    link("old", { expires_at: "2026-12-01T04:59:00Z" }),
    link("revoked", { revoked_at: "2026-12-29T10:00:00Z" }),
  ];
  const posts = [
    post("a", {
      review_link_id: "week-4",
      client_status: "changes",
      decided_by_name: "Doug",
      decided_at: hoursAgo(2),
    }),
    post("b", { review_link_id: "week-3", title: "Your first weeks, explained" }),
    post("c", { review_link_id: null, caption: "A draft" }),
  ];
  const comments = [note("n", "a", hoursAgo(2)), note("m", "a", hoursAgo(2.5))];
  const rows = linkRows(links, posts, comments, new Map(), NOW);

  it("says Open until or Ended", () => {
    expect(statusLabel(links[1], NOW)).toBe("Open until 7 Jan");
    expect(statusLabel(links[2], NOW)).toBe("Ended");
    expect(statusLabel(links[3], NOW)).toBe("Ended");
  });

  it("splits the links into tabs and counts them", () => {
    expect(tabCounts(rows)).toEqual({ all: 2, needs: 1, ended: 2 });
    expect(rows.filter((r) => inTab(r, "needs")).map((r) => r.link.id)).toEqual(["week-4"]);
  });

  it("puts unseen activity first, then the newest link", () => {
    expect(sortRows(rows).map((r) => r.link.id)).toEqual(["week-4", "old", "revoked", "week-3"]);
  });

  it("writes the banner for the newest unseen activity", () => {
    const banner = bannerFor(rows);
    expect(banner?.row.link.id).toBe("week-4");
    expect(banner?.text).toBe("Doug asked for changes on 1 post and left 2 notes in week-4");
    expect(banner?.at).toBe(hoursAgo(2));
    expect(
      bannerFor(linkRows(links, posts, comments, new Map([["a", hoursAgo(1)]]), NOW)),
    ).toBeNull();
  });

  it("searches link names, post titles and captions, ignoring case and accents", () => {
    const week3 = rows.find((r) => r.link.id === "week-3")!;
    expect(matches(week3, "WEEK")).toBe(true);
    expect(matches(week3, "first wéeks")).toBe(true);
    expect(matches(week3, "holiday")).toBe(false);
    expect(matches(week3, "  ")).toBe(true);
  });

  it("finds the drafts that aren't in a link", () => {
    expect(unlinked(posts).map((p) => p.id)).toEqual(["c"]);
    expect(draftsLine(1)).toBe("1 draft not in a link yet");
    expect(draftsLine(2)).toBe("2 drafts not in a link yet");
  });

  it("titles a card from its title, else its caption", () => {
    expect(cardTitle({ title: "Own title", caption: "x" })).toBe("Own title");
    expect(cardTitle({ title: null, caption: "First line\nsecond" })).toBe("First line");
    expect(cardTitle({ title: null, caption: "" })).toBe("No caption yet");
  });
});
