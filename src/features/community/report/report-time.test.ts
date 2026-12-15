// Time tracking (15 Dec 2026): durations, the week's hours, "+ Add time" form rules, and what the client sees.
import { describe, expect, it } from "vitest";
import { buildFrozen, readFrozen } from "./report-data";
import { slackText } from "./report-slack";
import {
  formatDuration,
  logProblem,
  parseDuration,
  splitDuration,
  type TimeEntry,
  timeProblem,
  weekNumbers,
  weekTime,
  weekTimeEntries,
} from "./report-rules";
import { at, log, NOW, post, WEEK } from "./report-test-data";

const entry = (over: Partial<TimeEntry>): TimeEntry => ({
  id: "t",
  person: "u1",
  done_on: "2026-12-15",
  minutes: 30,
  note: null,
  created_by: "u1",
  created_at: at(2026, 12, 15),
  ...over,
});

describe("durations", () => {
  it("reads hours and minutes", () => {
    expect(parseDuration("0", "30")).toEqual({ minutes: 30 });
    expect(parseDuration("1", "")).toEqual({ minutes: 60 });
    expect(parseDuration("", "45")).toEqual({ minutes: 45 });
    expect(parseDuration(" 2 ", "05")).toEqual({ minutes: 125 });
    expect(parseDuration("24", "0")).toEqual({ minutes: 1440 });
  });

  it("both empty is no time", () => {
    expect(parseDuration("", "")).toEqual({ minutes: null });
    expect(parseDuration("  ", "")).toEqual({ minutes: null });
  });

  it("refuses what it can't read, zero, minutes over 59 and more than a day", () => {
    expect(parseDuration("1.5", "")).toHaveProperty("error");
    expect(parseDuration("a", "")).toHaveProperty("error");
    expect(parseDuration("0", "0")).toEqual({
      error: "Add at least 1 minute, or leave both empty.",
    });
    expect(parseDuration("0", "75")).toEqual({ error: "Minutes go up to 59." });
    expect(parseDuration("24", "1")).toEqual({ error: "One entry can be 24 hours at most." });
  });

  it("says them plainly, and splits them back for editing", () => {
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(120)).toBe("2 h");
    expect(formatDuration(390)).toBe("6 h 30 min");
    expect(formatDuration(0)).toBe("0 min");
    expect(splitDuration(90)).toEqual({ hours: "1", mins: "30" });
    expect(splitDuration(null)).toEqual({ hours: "", mins: "" });
  });
});

describe("the week's hours", () => {
  it("adds logs' time (whoever logged it) and Add time (whoever it's for), by day", () => {
    const t = weekTime(
      [
        log({ id: "a", minutes: 30, created_by: "u2", done_on: "2026-12-14" }),
        log({ id: "b", minutes: null, created_by: "u2" }),
        log({ id: "c", minutes: 60, created_by: "u1", done_on: "2026-12-07" }), // last week
      ],
      [
        entry({ id: "x", person: "u1", minutes: 90, done_on: "2026-12-15" }),
        entry({ id: "y", person: "u2", minutes: 15, done_on: "2026-12-20" }), // Sunday
        entry({ id: "z", person: null, minutes: 10, done_on: "2026-12-21" }), // next week
      ],
      WEEK,
    );
    expect(t.minutes).toBe(135);
    expect(t.minutesDays).toEqual([30, 90, 0, 0, 0, 0, 15]);
    expect(t.minutesPeople).toEqual([
      { id: "u1", minutes: 90 },
      { id: "u2", minutes: 45 },
    ]);
  });

  it("never counts time as replies", () => {
    const n = weekNumbers([], [], WEEK, [entry({ minutes: 60 })]);
    expect(n.replies).toBe(0);
    expect(n.minutes).toBe(60);
  });

  it("lists the week's entries, newest day first", () => {
    const list = weekTimeEntries(
      [
        entry({ id: "1", done_on: "2026-12-14" }),
        entry({ id: "2", done_on: "2026-12-16" }),
        entry({ id: "3", done_on: "2026-12-01" }),
      ],
      WEEK,
    );
    expect(list.map((e) => e.id)).toEqual(["2", "1"]);
  });
});

describe("forms", () => {
  const draft = { person: "u1", doneOn: "2026-12-15", hours: "0", mins: "30", note: "" };
  it("Add time needs who, a day in the last 4 weeks and how long", () => {
    expect(timeProblem(draft, NOW)).toBeNull();
    expect(timeProblem({ ...draft, person: "" }, NOW)).toBe("Pick who did it.");
    expect(timeProblem({ ...draft, hours: "", mins: "" }, NOW)).toBe("Add how long it took.");
    expect(timeProblem({ ...draft, doneOn: "2026-10-01" }, NOW)).toBe(
      "Pick a day in the last 4 weeks.",
    );
    expect(timeProblem({ ...draft, note: "x".repeat(301) }, NOW)).toMatch(/note/);
  });

  it("Log work's time is optional, but has to make sense", () => {
    const l = {
      what: "A DM",
      kind: "dm" as const,
      platform: "instagram" as const,
      url: "",
      doneOn: "2026-12-15",
      highlight: false,
    };
    expect(logProblem(l, NOW)).toBeNull();
    expect(logProblem({ ...l, hours: "0", mins: "20" }, NOW)).toBeNull();
    expect(logProblem({ ...l, hours: "0", mins: "90" }, NOW)).toBe("Minutes go up to 59.");
  });
});

describe("what the client sees", () => {
  const base = {
    client: "Client",
    week: WEEK,
    posts: [post({ id: "p1", status_at: at(2026, 12, 15) })],
    logs: [log({ id: "l1", minutes: 45, created_by: "u2" })],
    time: [entry({ minutes: 90, person: "u1" })],
    rising: [],
    personName: (id: string | null) => (id === "u1" ? "Sam" : "Alex"),
    frozenBy: "Sam Rivers",
    now: NOW,
  };

  it("a finalized report keeps the hours, per person by name", () => {
    const r = buildFrozen({ ...base, draft: {} });
    expect(r.numbers.minutes).toBe(135);
    expect(r.numbers.minutesPeople).toEqual([
      { name: "Sam", minutes: 90 },
      { name: "Alex", minutes: 45 },
    ]);
    expect(r.showHours).toBe(false);
  });

  it("Slack says the total only when the team chose to show hours", () => {
    const hidden = buildFrozen({ ...base, draft: {} });
    const shown = buildFrozen({ ...base, draft: { showHours: true } });
    expect(slackText(hidden)).not.toMatch(/of work/);
    expect(slackText(shown).split("\n")[1]).toContain("2 h 15 min of work");
    // Never per person.
    expect(slackText(shown)).not.toMatch(/Sam 1 h|Alex 45/);
  });

  it("no hours, nothing to show even with the switch on", () => {
    const r = buildFrozen({ ...base, logs: [], time: [], draft: { showHours: true } });
    expect(r.showHours).toBe(false);
  });

  it("reports finalized before time tracking read as no hours", () => {
    const old = buildFrozen({ ...base, draft: {} }) as unknown as Record<string, unknown>;
    const numbers = { ...(old.numbers as object) } as Record<string, unknown>;
    delete numbers.minutes;
    delete numbers.minutesDays;
    delete numbers.minutesPeople;
    const r = readFrozen({ ...old, numbers, showHours: undefined })!;
    expect(r.numbers.minutes).toBe(0);
    expect(r.numbers.minutesPeople).toEqual([]);
    expect(r.showHours).toBe(false);
  });
});
