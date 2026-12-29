import { describe, expect, it } from "vitest";
import {
  linkLabel,
  loggedWeekLabel,
  loggedWeeks,
  logMeta,
  logRights,
  weekLogList,
} from "./report-rules";
import { at, log, NOW, WEEK } from "./report-test-data";

// The list of logs (29 Dec 2026, Figma 25j / 25k / M25c–e): Community › Logged and the report's "Logged this week".

describe("which weeks Community › Logged offers", () => {
  it("always this week, then earlier weeks with logs, newest first, with counts", () => {
    const logs = [
      log({ id: "a", done_on: "2026-12-15" }),
      log({ id: "b", done_on: "2026-12-09" }),
      log({ id: "c", done_on: "2026-12-07" }),
      log({ id: "d", done_on: "2026-11-02" }),
    ];
    expect(loggedWeeks(logs, NOW)).toEqual([
      { week: WEEK, count: 1 },
      { week: "2026-12-07", count: 2 },
      { week: "2026-11-02", count: 1 },
    ]);
  });

  it("offers this week even when nothing is logged", () => {
    expect(loggedWeeks([], NOW)).toEqual([{ week: WEEK, count: 0 }]);
  });

  it("leaves out logs past 90 days (waiting for the cleanup) and anything bad", () => {
    const logs = [
      log({ id: "edge", done_on: "2026-09-16" }), // 90 days before 15 Dec: still kept
      log({ id: "gone", done_on: "2026-09-15" }), // 91 days: cleaned up next time
      log({ id: "bad", done_on: "15-12-2026" }),
      log({ id: "later", done_on: "2026-12-28" }), // a week that hasn't started
    ];
    expect(loggedWeeks(logs, NOW)).toEqual([
      { week: WEEK, count: 0 },
      { week: "2026-09-14", count: 1 },
    ]);
  });
});

describe("the week picker's labels", () => {
  it("names this week and last week, then just the dates; finalized says so", () => {
    expect(loggedWeekLabel(WEEK, NOW)).toBe("This week · 14–20 Dec");
    expect(loggedWeekLabel("2026-12-07", NOW)).toBe("Last week · 7–13 Dec");
    expect(loggedWeekLabel("2026-11-30", NOW, true)).toBe("30 Nov – 6 Dec · finalized");
    expect(loggedWeekLabel("2026-12-28", new Date(2026, 11, 29))).toBe(
      "This week · 28 Dec – 3 Jan",
    );
  });
});

describe("the week's logs in order", () => {
  it("newest day first, then the newest logged; other weeks left out", () => {
    const logs = [
      log({ id: "mon", done_on: "2026-12-14", created_at: at(2026, 12, 15, 9) }),
      log({ id: "tue-early", done_on: "2026-12-15", created_at: at(2026, 12, 15, 8) }),
      log({ id: "tue-late", done_on: "2026-12-15", created_at: at(2026, 12, 15, 11) }),
      log({ id: "last-week", done_on: "2026-12-13" }),
    ];
    expect(weekLogList(logs, WEEK).map((l) => l.id)).toEqual(["tue-late", "tue-early", "mon"]);
  });
});

describe("who can do what with a log", () => {
  it("Edit and Delete are the logger's; the star is anyone's", () => {
    expect(logRights(log({ created_by: "me" }), "me", false)).toEqual({
      mine: true,
      canEdit: true,
      canDelete: true,
      canStar: true,
    });
    expect(logRights(log({ created_by: "sam" }), "me", false)).toEqual({
      mine: false,
      canEdit: false,
      canDelete: false,
      canStar: true,
    });
  });

  it("nothing changes in a finalized week, not even your own", () => {
    expect(logRights(log({ created_by: "me" }), "me", true)).toEqual({
      mine: true,
      canEdit: false,
      canDelete: false,
      canStar: false,
    });
  });

  it("a removed account's log, or nobody signed in: nobody's own", () => {
    expect(logRights(log({ created_by: null }), "me", false).mine).toBe(false);
    expect(logRights(log({ created_by: null }), null, false).mine).toBe(false);
  });
});

describe("how a log reads", () => {
  it("shortens a link without https:// or www.", () => {
    expect(linkLabel("https://www.reddit.com/r/BabyBumps/")).toBe("reddit.com/r/BabyBumps");
    expect(linkLabel("https://x.com/obuhealth/status/1874012345678901234")).toBe(
      "x.com/obuhealth/status/187401234567…",
    );
    expect(linkLabel("https://x.com/a", 10)).toBe("x.com/a");
  });

  it("kind · day · time · who, with no time when there's none", () => {
    expect(logMeta(log({ kind: "comment", done_on: "2026-12-29", minutes: 30 }), "You")).toBe(
      "Comment · Tue 29 Dec · 30 min · You",
    );
    expect(logMeta(log({ kind: "group_post", done_on: "2026-12-28", minutes: null }), "Sam")).toBe(
      "Group post · Mon 28 Dec · Sam",
    );
  });
});
