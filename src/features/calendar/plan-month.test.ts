import { describe, expect, it } from "vitest";
import type { PlanSuggestion } from "../../lib/ai/ai-api";
import {
  suggestedPlanCount,
  factChips,
  ideaFromSuggestion,
  PLAN_LINE_MS,
  planEvents,
  planLoadingLines,
  planRange,
  planLabelFor,
  customRangeProblem,
  planBatches,
} from "./plan-month";

describe("planEvents: code rules + Nager, never AI", () => {
  it("lists January's events, with Resolution season dated inside the month", () => {
    const holidays = new Map([
      [
        2027,
        [
          {
            date: "2027-01-01",
            localName: "New Year's Day",
            name: "New Year's Day",
            global: true,
            types: ["Public"],
          },
        ],
      ],
    ]);
    const events = planEvents("2027-01", holidays as never);
    expect(events.every((e) => e.date.startsWith("2027-01-"))).toBe(true);
    expect(events.find((e) => e.name.includes("Resolution"))?.date).toBe("2027-01-01");
    expect(events.some((e) => e.kind === "holiday")).toBe(true);
  });

  it("still has code events when holidays failed to load", () => {
    const events = planEvents("2027-01", new Map());
    expect(events.length).toBeGreaterThan(0);
    expect(events.some((e) => e.kind === "holiday")).toBe(false);
  });
});

describe("factChips", () => {
  it("B5: no saved pull → based on the client's pillars and dates", () => {
    expect(
      factChips(
        { events: 2, bestFormat: null, bestTime: null, boardIdeas: 0, basis: "brand", pillars: 4 },
        "December",
        "ABCU",
      ),
    ).toEqual(["Based on ABCU’s pillars and dates", "2 events in December"]);
    expect(
      factChips(
        { events: 0, bestFormat: null, bestTime: null, boardIdeas: 1, basis: "brand", pillars: 0 },
        "December",
        "ABCU",
      )[0],
    ).toBe("Based on ABCU’s dates (no pillars or pull yet)");
  });

  it("reads like the 10 frame", () => {
    expect(
      factChips(
        { events: 4, bestFormat: "Reels", bestTime: "Tue evening", boardIdeas: 2 },
        "January",
      ),
    ).toEqual([
      "4 events in January",
      "Reels win right now",
      "Tue evening works best",
      "2 ideas on your board",
    ]);
  });
  it("leaves out what isn't known", () => {
    expect(
      factChips({ events: 0, bestFormat: null, bestTime: null, boardIdeas: 0 }, "March"),
    ).toEqual(["No events in March"]);
  });
});

describe("ideaFromSuggestion: idea board, never the calendar", () => {
  const s: PlanSuggestion = {
    date: "2027-01-05",
    platform: "tiktok",
    format: "video",
    title: "Clinician answers: is Dry January worth it?",
    reason: "Q&A videos are Hims’ best TikTok format this month.",
    sources: [
      {
        id: "post-1",
        brand: "Hims",
        platform: "tiktok",
        format: "video",
        postedAt: "2026-11-09T22:00:00Z",
        url: "https://x",
        likes: 9800,
        views: 1,
      },
    ],
  };
  it("is an AI idea with the title first, the reason and the suggested day", () => {
    const idea = ideaFromSuggestion(s);
    expect(idea).toMatchObject({
      kind: "ai",
      note: "Clinician answers: is Dry January worth it?\nWhy: Q&A videos are Hims’ best TikTok format this month.",
      platform: "tiktok",
      format: "video",
      source_post_id: "post-1",
      source_snapshot: { saved_from: "plan", suggested_date: "2027-01-05", brand: "Hims" },
    });
  });
});

describe("planLoadingLines: what Blip/Scanning says while planning", () => {
  it("B5: no saved pull → the brand, not competitors", () => {
    expect(planLoadingLines("December", false)[1]).toBe("Reading the brand’s pillars…");
  });
  it("events, competitors, then writing, in turn", () => {
    expect(planLoadingLines("the next 30 days")).toEqual([
      "Scanning the events in the next 30 days…",
      "Checking what’s working for competitors…",
      "Writing ideas…",
    ]);
    expect(PLAN_LINE_MS).toBeGreaterThanOrEqual(1500);
  });
});

describe("suggested idea count (round 3)", () => {
  const posts = (brand: string, platform: string, n: number) =>
    Array.from({ length: n }, () => ({ competitor_id: brand, platform }));
  it("follows competitors' weekly rhythm on the client's platforms", () => {
    // Instagram median 9 posts in 30 days (≈ 2.1 / week) → ≈ 9 a month → 10.
    const ig = [
      ...posts("a", "instagram", 13),
      ...posts("b", "instagram", 9),
      ...posts("c", "instagram", 4),
    ];
    // Batch 5: × the range's weeks, any count 3–30 (no longer snapped to 6 / 10 / 15).
    expect(suggestedPlanCount(ig, ["instagram"])).toEqual({ count: 9, perWeek: 2.1 });
    // + TikTok median 6 (1.4 / week) → 3.5 a week → 15 in 30 days, 7 in the rest of a month (14 days).
    const both = [...ig, ...posts("a", "tiktok", 6), ...posts("b", "tiktok", 6)];
    expect(suggestedPlanCount(both, ["instagram", "tiktok"]).count).toBe(15);
    expect(suggestedPlanCount(both, ["instagram", "tiktok"], 30, 14).count).toBe(7);
    expect(suggestedPlanCount(both, ["instagram", "tiktok"], 30, 42).count).toBe(21);
    // Quiet competitors: at least 3; no pull: 6.
    expect(suggestedPlanCount(posts("a", "instagram", 4), ["instagram"]).count).toBe(4);
    expect(suggestedPlanCount(posts("a", "instagram", 1), ["instagram"], 30, 7).count).toBe(3);
    expect(suggestedPlanCount([], ["instagram"])).toEqual({ count: 6, perWeek: 0 });
  });
});

describe("Batch 5: Plan for a range", () => {
  const today = "2026-12-10";
  it("presets from today", () => {
    expect(planRange("next30", today)).toEqual({ kind: "next30", from: today, to: "2027-01-08" });
    expect(planRange("restOfMonth", today)).toEqual({
      kind: "restOfMonth",
      from: today,
      to: "2026-12-31",
    });
    expect(planRange("nextMonth", today)).toEqual({
      kind: "nextMonth",
      from: "2027-01-01",
      to: "2027-01-31",
    });
  });
  it("the button says the range", () => {
    expect(planLabelFor(planRange("next30", today))).toBe("Plan the next 30 days");
    expect(planLabelFor(planRange("restOfMonth", today))).toBe("Plan the rest of December");
    expect(planLabelFor(planRange("nextMonth", today))).toBe("Plan January");
    expect(planLabelFor({ kind: "custom", from: "2026-12-14", to: "2027-01-20" })).toBe(
      "Plan 14 Dec – 20 Jan",
    );
  });
  it("custom ranges: from today, up to 6 weeks, within 4 months", () => {
    expect(customRangeProblem("2026-12-14", "2027-01-24", today)).toBeNull(); // 42 days
    expect(customRangeProblem("2026-12-14", "2027-01-25", today)).toBe("Up to 6 weeks at a time.");
    expect(customRangeProblem("2026-12-09", "2026-12-20", today)).toBe("Start today or later.");
    expect(customRangeProblem("2026-12-20", "2026-12-14", today)).toBe(
      "The end is before the start.",
    );
    expect(customRangeProblem("2027-04-10", "2027-04-20", today)).toBe(
      "Blip plans up to 4 months ahead.",
    );
  });
  it("over 15 ideas: two calls on the two halves of the dates, never over 15 each", () => {
    const r = planRange("next30", today);
    expect(planBatches(r, 12)).toEqual([{ from: r.from, to: r.to, count: 12 }]);
    expect(planBatches(r, 30)).toEqual([
      { from: "2026-12-10", to: "2026-12-24", count: 15 },
      { from: "2026-12-25", to: "2027-01-08", count: 15 },
    ]);
    const b = planBatches(r, 22);
    expect(b.map((x) => x.count)).toEqual([11, 11]);
    expect(planBatches(r, 99).every((x) => x.count <= 15)).toBe(true);
  });
  it("events follow the range", () => {
    const ev = planEvents({ from: "2026-12-20", to: "2027-01-05" }, new Map());
    expect(ev.every((e) => e.date >= "2026-12-20" && e.date <= "2027-01-05")).toBe(true);
  });
});
