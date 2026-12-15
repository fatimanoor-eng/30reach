import { describe, expect, it } from "vitest";
import {
  checkUrl,
  dayKey,
  defaultWeek,
  type LogDraft,
  logDayOptions,
  loggedLine,
  logProblem,
  parseDay,
  shotPath,
  validWeek,
  weekKey,
  weekLabel,
  weekLogs,
  weekLongLabel,
  weekNumbers,
  weekOptions,
  weekPosts,
} from "./report-rules";

import { at, log, NOW, post, WEEK } from "./report-test-data";

describe("weeks", () => {
  it("keys a week by its Monday, Sunday night included", () => {
    expect(weekKey(NOW)).toBe(WEEK);
    expect(weekKey(new Date(2026, 11, 14, 0, 0))).toBe(WEEK);
    expect(weekKey(new Date(2026, 11, 20, 23, 59))).toBe(WEEK);
    expect(weekKey(new Date(2026, 11, 21, 0, 0))).toBe("2026-12-21");
  });

  it("reads only real YYYY-MM-DD days", () => {
    expect(dayKey(parseDay("2026-12-14")!)).toBe("2026-12-14");
    expect(parseDay("2026-02-30")).toBeNull();
    expect(parseDay("14-12-2026")).toBeNull();
    expect(parseDay("")).toBeNull();
    expect(parseDay(undefined)).toBeNull();
  });

  it("offers this week and the 4 before, newest first", () => {
    expect(weekOptions(NOW)).toEqual([
      "2026-12-14",
      "2026-12-07",
      "2026-11-30",
      "2026-11-23",
      "2026-11-16",
    ]);
  });

  it("accepts a week from the URL only if it is a Monday on offer", () => {
    expect(validWeek("2026-12-07", NOW)).toBe("2026-12-07");
    expect(validWeek("2026-12-08", NOW)).toBeNull(); // a Tuesday
    expect(validWeek("2026-12-21", NOW)).toBeNull(); // next week
    expect(validWeek("2026-11-09", NOW)).toBeNull(); // too old
    expect(validWeek("nope", NOW)).toBeNull();
    expect(validWeek(undefined, NOW)).toBeNull();
  });

  it("labels weeks, across months and years", () => {
    expect(weekLabel("2026-12-07")).toBe("7–13 Dec");
    expect(weekLabel("2026-11-30")).toBe("30 Nov – 6 Dec");
    expect(weekLabel("2026-12-28")).toBe("28 Dec – 3 Jan");
    expect(weekLongLabel("2026-12-07")).toBe("7–13 December 2026");
    expect(weekLongLabel("2026-11-30")).toBe("30 November – 6 December 2026");
    expect(weekLongLabel("2026-12-28")).toBe("28 December 2026 – 3 January 2027");
  });

  it("opens last week on Monday morning while it has work and isn't frozen", () => {
    const monday = new Date(2026, 11, 14, 9);
    expect(defaultWeek(monday, { frozen: new Set(), activeLastWeek: true })).toBe("2026-12-07");
    expect(defaultWeek(monday, { frozen: new Set(["2026-12-07"]), activeLastWeek: true })).toBe(
      WEEK,
    );
    expect(defaultWeek(monday, { frozen: new Set(), activeLastWeek: false })).toBe(WEEK);
    // Any other day: this week.
    expect(defaultWeek(NOW, { frozen: new Set(), activeLastWeek: true })).toBe(WEEK);
  });
});

describe("what counts for a week", () => {
  it("counts commented posts by when they were marked, not when they were posted", () => {
    const posts = [
      post({ id: "in", status_at: at(2026, 12, 14, 0, 1) }),
      post({ id: "sun", status_at: at(2026, 12, 20, 23, 59) }),
      post({ id: "before", status_at: at(2026, 12, 13, 23, 59) }),
      post({ id: "after", status_at: at(2026, 12, 21, 0, 0) }),
      post({ id: "skipped", status: "skipped" }),
      post({ id: "new", status: "new", status_at: null }),
    ];
    expect(weekPosts(posts, WEEK).map((p) => p.id)).toEqual(["in", "sun"]);
  });

  it("counts logs by the day they were done", () => {
    const logs = [
      log({ id: "mon", done_on: "2026-12-14" }),
      log({ id: "sun", done_on: "2026-12-20" }),
      log({ id: "old", done_on: "2026-12-13" }),
      log({ id: "next", done_on: "2026-12-21" }),
    ];
    expect(weekLogs(logs, WEEK).map((l) => l.id)).toEqual(["mon", "sun"]);
    expect(weekLogs(logs, "bad")).toEqual([]);
  });

  it("adds up section 1: replies, days, platforms, people, highlights, replied to us, skipped", () => {
    const posts = [
      post({ id: "a", platform: "reddit", status_at: at(2026, 12, 14), highlight: true }),
      post({
        id: "b",
        platform: "reddit",
        status_at: at(2026, 12, 15),
        highlight: true,
        outcome: "They thanked us",
      }),
      post({ id: "c", platform: "instagram", status_at: at(2026, 12, 15), status_by: "u2" }),
      post({ id: "s1", status: "skipped", status_at: at(2026, 12, 15) }),
      post({ id: "s-old", status: "skipped", status_at: at(2026, 12, 10) }),
      post({ id: "old", status_at: at(2026, 12, 10), highlight: true }),
    ];
    const logs = [
      log({ id: "l1", platform: "facebook", kind: "group_post", done_on: "2026-12-20" }),
      log({ id: "l2", platform: "instagram", highlight: true, outcome: "  " }),
    ];
    const n = weekNumbers(posts, logs, WEEK);
    expect(n.replies).toBe(5);
    expect(n.fromCommunity).toBe(3);
    expect(n.logged).toBe(2);
    expect(n.days).toEqual([1, 3, 0, 0, 0, 0, 1]);
    expect(n.platforms).toEqual([
      { platform: "instagram", count: 2 },
      { platform: "reddit", count: 2 },
      { platform: "facebook", count: 1 },
    ]);
    expect(n.people).toEqual([
      { id: "u2", count: 3 },
      { id: "u1", count: 2 },
    ]);
    expect(n.highlights).toBe(3);
    expect(n.repliedToUs).toBe(1); // a blank outcome isn't one
    expect(n.skipped).toBe(1);
  });

  it("puts a late Sunday reply on Sunday across a clock change (any time zone)", () => {
    // Weeks holding the US (14 Mar 2027) and EU (28 Mar 2027) clock changes.
    for (const week of ["2027-03-08", "2027-03-22"]) {
      const sunday = parseDay(week)!;
      sunday.setDate(sunday.getDate() + 6);
      sunday.setHours(23, 30);
      const n = weekNumbers([post({ status_at: sunday.toISOString() })], [], week);
      expect(n.days).toEqual([0, 0, 0, 0, 0, 0, 1]);
    }
  });

  it("is all zeros for an empty week", () => {
    const n = weekNumbers([], [], WEEK);
    expect(n.replies).toBe(0);
    expect(n.platforms).toEqual([]);
    expect(n.people).toEqual([]);
  });

  it("says what was logged outside the app, by type", () => {
    expect(loggedLine([], WEEK)).toBe("");
    expect(
      loggedLine(
        [
          log({ id: "1", kind: "dm" }),
          log({ id: "2", kind: "group_post" }),
          log({ id: "3", kind: "dm" }),
          log({ id: "4", kind: "comment", done_on: "2026-12-01" }),
        ],
        WEEK,
      ),
    ).toBe("3 logged outside the app · 2 DMs, 1 group post");
    expect(loggedLine([log({ kind: "dm" })], WEEK)).toBe("1 logged outside the app · 1 DM");
  });
});

describe("+ Log form", () => {
  it("takes links with or without https", () => {
    expect(checkUrl("")).toEqual({ url: null });
    expect(checkUrl("  ")).toEqual({ url: null });
    expect(checkUrl("https://reddit.com/r/x")).toEqual({ url: "https://reddit.com/r/x" });
    expect(checkUrl("HTTPS://reddit.com")).toEqual({ url: "https://reddit.com" });
    expect(checkUrl("http://reddit.com")).toEqual({ url: "https://reddit.com" });
    expect(checkUrl("reddit.com/r/x")).toEqual({ url: "https://reddit.com/r/x" });
    expect(checkUrl("a b.com")).toEqual({ error: "A link can’t have spaces." });
    expect(checkUrl("ftp://x.com")).toEqual({ error: "Paste the full link (https://…)." });
    expect(checkUrl(`https://x.com/${"a".repeat(500)}`)).toEqual({
      error: "That link is too long.",
    });
  });

  it("offers today, yesterday and back 4 weeks", () => {
    const days = logDayOptions(NOW);
    expect(days).toHaveLength(29);
    expect(days[0]).toEqual({ value: "2026-12-15", label: "Today, 15 Dec" });
    expect(days[1]).toEqual({ value: "2026-12-14", label: "Yesterday, 14 Dec" });
    expect(days[2]).toEqual({ value: "2026-12-13", label: "Sun 13 Dec" });
    expect(days[28].value).toBe("2026-11-17");
  });

  it("names the first problem with the form", () => {
    const ok: LogDraft = {
      what: "Answered a DM",
      kind: "dm",
      platform: "instagram",
      url: "",
      doneOn: "2026-12-15",
      highlight: false,
    };
    expect(logProblem(ok, NOW)).toBeNull();
    expect(logProblem({ ...ok, what: "  " }, NOW)).toBe("Say what you did.");
    expect(logProblem({ ...ok, what: "a".repeat(1001) }, NOW)).toBe(
      "Keep it under 1000 characters.",
    );
    expect(logProblem({ ...ok, url: "not a link" }, NOW)).toBe("A link can’t have spaces.");
    expect(logProblem({ ...ok, doneOn: "2026-11-01" }, NOW)).toBe(
      "Pick a day in the last 4 weeks.",
    );
    expect(logProblem({ ...ok, doneOn: "2026-12-16" }, NOW)).toBe(
      "Pick a day in the last 4 weeks.",
    );
  });

  it("names screenshots so a new one never overwrites the old", () => {
    expect(shotPath("c1", "logs", "l1", "webp", 36)).toBe("c1/logs/l1-10.webp");
    expect(shotPath("c1", "posts", "p1", "jpg", 1)).not.toBe(
      shotPath("c1", "posts", "p1", "jpg", 2),
    );
  });
});
