import { describe, expect, it } from "vitest";
import {
  finalizedBy,
  buildFrozen,
  type DraftData,
  logWhere,
  moveHighlight,
  postWhere,
  readFrozen,
  reportChecklist,
  risingForReport,
  weekHighlights,
} from "./report-data";
import { weekNumbers } from "./report-rules";
import { at, log, NOW, post, WEEK } from "./report-test-data";

const posts = [
  post({
    id: "p1",
    platform: "reddit",
    community: "Pageants",
    author: "u_someone",
    title: "Any tips?",
    body: "First   pageant\nnext month",
    status_at: at(2026, 12, 14, 9),
    highlight: true,
    reply_url: "https://reddit.com/r/Pageants/c/1",
    outcome: "They asked for the guide ",
  }),
  post({ id: "p2", author: "miss_teen", status_at: at(2026, 12, 15, 9), highlight: true }),
  post({ id: "p3", status_at: at(2026, 12, 15, 10) }),
  post({ id: "old", status_at: at(2026, 12, 1), highlight: true }),
];
const logs = [
  log({ id: "l1", kind: "dm", platform: "instagram", done_on: "2026-12-14", highlight: true }),
  log({ id: "l2", kind: "group_post", platform: "facebook", done_on: "2026-12-16" }),
];

describe("where a highlight happened", () => {
  it("names the post's place", () => {
    expect(postWhere({ platform: "reddit", community: "Pageants", author: "x" })).toBe(
      "r/Pageants",
    );
    expect(postWhere({ platform: "instagram", community: null, author: "miss_teen" })).toBe(
      "@miss_teen",
    );
    expect(postWhere({ platform: "x", community: null, author: "@already" })).toBe("@already");
    expect(postWhere({ platform: "reddit", community: null, author: "u_name" })).toBe("u_name");
    expect(postWhere({ platform: "tiktok", community: null, author: "" })).toBe("TikTok");
  });

  it("names the log's kind and platform", () => {
    expect(logWhere({ kind: "dm", platform: "instagram" })).toBe("Instagram DM");
    expect(logWhere({ kind: "group_post", platform: "facebook" })).toBe("Facebook group");
    expect(logWhere({ kind: "comment", platform: "tiktok" })).toBe("TikTok comment");
    expect(logWhere({ kind: "other", platform: "reddit" })).toBe("Reddit");
    expect(logWhere({ kind: "dm", platform: "other" })).toBe("DM");
    expect(logWhere({ kind: "other", platform: "other" })).toBe("Other");
  });
});

describe("highlights", () => {
  it("lists the week's starred posts and logs, oldest first", () => {
    const h = weekHighlights(posts, logs, WEEK);
    expect(h.map((x) => x.key)).toEqual(["post:p1", "log:l1", "post:p2"]);
    expect(h[0]).toMatchObject({
      where: "r/Pageants",
      quote: "Any tips? · First pageant next month",
      reply: "Our reply",
      url: "https://reddit.com/r/Pageants/c/1",
    });
    expect(h[1]).toMatchObject({ where: "Instagram DM", quote: "", reply: "Answered a DM" });
  });

  it("follows the team's order, new stars after it", () => {
    const h = weekHighlights(posts, logs, WEEK, ["post:p2", "gone:x"]);
    expect(h.map((x) => x.key)).toEqual(["post:p2", "post:p1", "log:l1"]);
  });

  it("moves one up or down, never past the ends", () => {
    const h = weekHighlights(posts, logs, WEEK);
    expect(moveHighlight(h, "log:l1", -1)).toEqual(["log:l1", "post:p1", "post:p2"]);
    expect(moveHighlight(h, "log:l1", 1)).toEqual(["post:p1", "post:p2", "log:l1"]);
    expect(moveHighlight(h, "post:p1", -1)).toEqual(["post:p1", "log:l1", "post:p2"]);
    expect(moveHighlight(h, "post:p2", 1)).toEqual(["post:p1", "log:l1", "post:p2"]);
    expect(moveHighlight(h, "missing", 1)).toEqual(["post:p1", "log:l1", "post:p2"]);
  });
});

describe("checklist", () => {
  const numbers = weekNumbers(posts, logs, WEEK);
  const highlights = weekHighlights(posts, logs, WEEK);

  it("starts with what's still to do", () => {
    const empty = reportChecklist({
      numbers: weekNumbers([], [], WEEK),
      highlights: [],
      draft: {},
      rising: 0,
    });
    expect(empty.map((c) => c.status)).toEqual([
      "No replies yet this week",
      "Star your best replies",
      "Ask Blip, or add a topic",
      "Add a post idea",
      "Write 2 or 3 lines",
    ]);
    expect(empty.every((c) => c.state === "todo")).toBe(true);
  });

  it("counts highlights still missing an outcome, and unchecked themes", () => {
    const c = reportChecklist({
      numbers,
      highlights,
      draft: { themes: [{ title: "Nerves", text: "", count: 2 }] },
      rising: 0,
    });
    expect(c[0]).toMatchObject({ status: "Done", state: "done" });
    expect(c[1]).toMatchObject({ status: "Add what happened to 2 highlights", state: "todo" });
    expect(c[2]).toMatchObject({ status: "Blip wrote these. Read them over", state: "todo" });
  });

  it("is all done once everything is in", () => {
    const done: DraftData = {
      themes: [{ title: "Nerves", text: "", count: 2 }],
      themesChecked: true,
      ideas: ["A post"],
      next: "Keep going",
    };
    const filled = highlights.map((h) => ({ ...h, outcome: "Replied" }));
    const c = reportChecklist({ numbers, highlights: filled, draft: done, rising: 0 });
    expect(c.every((x) => x.state === "done")).toBe(true);
    // Rising searches alone fill Ideas for next posts.
    expect(reportChecklist({ numbers, highlights, draft: {}, rising: 2 })[3].state).toBe("done");
  });

  it("only checks the first 5 highlights", () => {
    const many = Array.from({ length: 7 }, (_, i) => ({
      ...highlights[0],
      key: `post:${i}`,
      outcome: i < 5 ? "Yes" : null,
    }));
    expect(reportChecklist({ numbers, highlights: many, draft: {}, rising: 0 })[1].state).toBe(
      "done",
    );
  });
});

describe("freeze", () => {
  const names: Record<string, string> = { u1: "Sam Rivers", u2: "Ana Lee" };
  const base = {
    client: "Debbie Carol",
    week: WEEK,
    posts,
    logs,
    rising: [],
    personName: (id: string | null) => (id ? (names[id] ?? "Someone") : "the team"),
    frozenBy: "Sam Rivers",
    now: NOW,
  };

  it("keeps everything as it is, numbers with names", () => {
    const r = buildFrozen({
      ...base,
      draft: {
        themes: [
          { title: "Nerves", text: "First-timers worry", count: 3 },
          { title: " ", text: "", count: 1 },
        ],
        ideas: [" A post ", ""],
        next: "  Keep going \n",
      },
      rising: Array.from({ length: 7 }, (_, i) => ({ query: `q${i}`, growth: "+50%" })),
    });
    expect(r.v).toBe(1);
    expect(r.numbers.replies).toBe(5);
    expect(r.numbers.people).toEqual([
      { name: "Sam Rivers", count: 3 },
      { name: "Ana Lee", count: 2 },
    ]);
    expect(r.highlights.map((h) => h.where)).toEqual(["r/Pageants", "Instagram DM", "@miss_teen"]);
    expect(r.highlights[0]).not.toHaveProperty("key");
    expect(r.highlights[0]).not.toHaveProperty("id");
    expect(r.highlights[0].outcome).toBe("They asked for the guide");
    expect(r.numbers.repliedToUs).toBe(1);
    expect(r.themes).toHaveLength(1);
    expect(r.ideas).toEqual(["A post"]);
    expect(r.next).toBe("Keep going");
    expect(r.rising).toHaveLength(5);
    expect(r.frozenAt).toBe(NOW.toISOString());
  });

  it("takes only 5 highlights and counts from those", () => {
    const starred = Array.from({ length: 7 }, (_, i) =>
      post({ id: `s${i}`, status_at: at(2026, 12, 15, 8 + i), highlight: true, outcome: "Yes" }),
    );
    const r = buildFrozen({ ...base, posts: starred, logs: [], draft: {} });
    expect(r.highlights).toHaveLength(5);
    expect(r.numbers.highlights).toBe(5);
    expect(r.numbers.repliedToUs).toBe(5);
    expect(r.numbers.replies).toBe(7);
  });

  it("reads back only a report version it knows", () => {
    const r = buildFrozen({ ...base, draft: {} });
    expect(readFrozen(JSON.parse(JSON.stringify(r)))).toEqual(r);
    expect(readFrozen(null)).toBeNull();
    expect(readFrozen({ v: 2, numbers: {}, highlights: [] })).toBeNull();
    expect(readFrozen({ v: 1, highlights: [] })).toBeNull();
    const old = readFrozen({ v: 1, numbers: r.numbers, highlights: [] })!;
    expect(old.themes).toEqual([]);
    expect(old.next).toBe("");
  });
});

describe("rising searches", () => {
  it("puts breakouts first, then most growth, once each, at most 5", () => {
    const r = risingForReport([
      {
        rising: [
          { query: "pageant tips", growth: "+120%", breakout: false },
          { query: "Pageant interview", growth: "Breakout", breakout: true },
          { query: "gown", growth: "+1,200%", breakout: false },
        ],
      },
      {
        rising: [
          { query: "PAGEANT TIPS", growth: "+900%", breakout: false },
          { query: "a", growth: "+10%", breakout: false },
          { query: "b", growth: "+20%", breakout: false },
          { query: "c", growth: "+30%", breakout: false },
        ],
      },
    ]);
    expect(r.map((x) => x.query)).toEqual(["Pageant interview", "gown", "pageant tips", "c", "b"]);
  });
});

describe("finalized line", () => {
  it("names who finalized it and the day, with the year only when it isn't this year", () => {
    const now = new Date("2026-12-15T15:00:00Z");
    expect(finalizedBy("Sam", "2026-12-14T09:00:00Z", now)).toBe("Finalized by Sam on 14 Dec");
    expect(finalizedBy("Sam", "2025-12-29T09:00:00Z", now)).toBe("Finalized by Sam on 29 Dec 2025");
    expect(finalizedBy("Sam", null, now)).toBe("Finalized by Sam");
  });
});
