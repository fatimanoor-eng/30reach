// Plan {month} (10) rules. Pure functions, tested in plan-month.test.ts.
// The AI only SUGGESTS. Events come from code rules + Nager (never AI). Picked ideas are saved to the
// idea board (kind 'ai'); they reach the calendar only when a person plans them ("Add to calendar as
// Ideas", "Plan on {date}", Plan it or drag), CLAUDE.md rules 5 and 6.

import type { PlanEvent, PlanFacts, PlanSuggestion } from "../../lib/ai/ai-api";
import type { NewIdea } from "../ideas/ideas-api";
import { DEFAULT_EVENT_RULES, type EventRules, eventsInRange, type HolidayRow } from "./events";
import { addDays, daysBetween, isoDay, lastDayOfMonth, type IsoDay } from "./events/dates";
import { dayMonth, monthName } from "./format";

// ───────────────────────────── Batch 5 (audit 1 Dec): "Plan for" a range
export type PlanRangeKind = "next30" | "restOfMonth" | "nextMonth" | "custom";
export type PlanRange = { kind: PlanRangeKind; from: IsoDay; to: IsoDay };

/** Custom ranges: up to 6 weeks (= the plan-month function's PLAN_MAX_DAYS), ending within ~4 months. */
export const PLAN_MAX_DAYS = 42;
export const PLAN_AHEAD_DAYS = 125;
/** Ideas: 3–30 in all; a call makes at most 15 (Groq's 8K tokens a minute), so more come in batches. */
export const PLAN_MIN_IDEAS = 3;
export const PLAN_MAX_IDEAS = 30;
export const PLAN_BATCH = 15;

/** The dates for a preset, from today (US Eastern day, like the rest of the calendar). */
export function planRange(kind: Exclude<PlanRangeKind, "custom">, today: IsoDay): PlanRange {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1;
  if (kind === "restOfMonth") return { kind, from: today, to: lastDayOfMonth(y, m) };
  if (kind === "nextMonth")
    return { kind, from: isoDay(y, m + 1, 1), to: lastDayOfMonth(y, m + 1) };
  return { kind, from: today, to: addDays(today, 29) };
}

/** A custom range's problem in words, or null when it can be planned. */
export function customRangeProblem(from: IsoDay, to: IsoDay, today: IsoDay): string | null {
  if (!from || !to) return "Pick both dates.";
  if (from < today) return "Start today or later.";
  if (to < from) return "The end is before the start.";
  if (daysBetween(from, to) + 1 > PLAN_MAX_DAYS) return "Up to 6 weeks at a time.";
  if (daysBetween(today, to) > PLAN_AHEAD_DAYS) return "Blip plans up to 4 months ahead.";
  return null;
}

/** "the next 30 days", "the rest of December", "January", "3 Dec – 14 Jan" (after "Plan "). */
export function rangeName(r: PlanRange): string {
  if (r.kind === "next30") return "the next 30 days";
  if (r.kind === "restOfMonth") return `the rest of ${monthName(r.from)}`;
  if (r.kind === "nextMonth") return monthName(r.from);
  return r.from === r.to ? dayMonth(r.from) : `${dayMonth(r.from)} – ${dayMonth(r.to)}`;
}
/** The button and drawer title: "Plan the next 30 days". */
export const planLabelFor = (r: PlanRange) => `Plan ${rangeName(r)}`;
/** Days in the range (inclusive). */
export const rangeDays = (r: Pick<PlanRange, "from" | "to">) => daysBetween(r.from, r.to) + 1;

/**
 * More than 15 ideas → two calls, each for half the dates (so they don't overlap), the ideas split by
 * the days in each half. The browser sends them one after the other (Groq's per-minute limit).
 */
export function planBatches(
  r: Pick<PlanRange, "from" | "to">,
  count: number,
): { from: IsoDay; to: IsoDay; count: number }[] {
  const n = Math.min(PLAN_MAX_IDEAS, Math.max(PLAN_MIN_IDEAS, Math.round(count)));
  const days = rangeDays(r);
  if (n <= PLAN_BATCH || days < 2)
    return [{ from: r.from, to: r.to, count: Math.min(n, PLAN_BATCH) }];
  const firstDays = Math.ceil(days / 2);
  const mid = addDays(r.from, firstDays - 1);
  const a = Math.min(PLAN_BATCH, Math.max(PLAN_MIN_IDEAS, Math.round((n * firstDays) / days)));
  const b = Math.min(PLAN_BATCH, Math.max(PLAN_MIN_IDEAS, n - a));
  return [
    { from: r.from, to: mid, count: a },
    { from: addDays(mid, 1), to: r.to, count: b },
  ];
}

/**
 * The range's events for the prompt: every kind (toggles only hide them on the grid), one entry per
 * event, dated on its first day inside the range ("Resolution season" from 26 Dec → the range's start).
 * `month` ("2027-01") still works: that whole month.
 */
export function planEvents(
  range: string | Pick<PlanRange, "from" | "to">,
  holidays: ReadonlyMap<number, HolidayRow[]>,
  rules: EventRules = DEFAULT_EVENT_RULES,
): PlanEvent[] {
  let from: IsoDay;
  let to: IsoDay;
  if (typeof range === "string") {
    const [y, m] = range.split("-").map(Number);
    from = isoDay(y, m - 1, 1);
    to = lastDayOfMonth(y, m - 1);
  } else ({ from, to } = range);
  return eventsInRange(from, to, holidays, rules).map((e) => ({
    date: e.start < from ? from : e.start,
    name: e.name,
    kind: e.kind,
  }));
}

/**
 * The "30reach looked at" chips, from code facts (never the model). `period`: "December", "the next 30 days".
 * B5: without a saved pull the plan comes from the brand, so the first chip says so (`client`: "Acme Health").
 */
export function factChips(facts: PlanFacts, period: string, client = "the client"): string[] {
  const basis =
    facts.basis === "brand"
      ? facts.pillars
        ? `Based on ${client}’s pillars and dates`
        : `Based on ${client}’s dates (no pillars or pull yet)`
      : null;
  return [
    basis,
    facts.events === 0
      ? `No events in ${period}`
      : `${facts.events} ${facts.events === 1 ? "event" : "events"} in ${period}`,
    facts.bestFormat && `${facts.bestFormat} win right now`,
    facts.bestTime && `${facts.bestTime} works best`,
    facts.boardIdeas > 0 &&
      `${facts.boardIdeas} ${facts.boardIdeas === 1 ? "idea" : "ideas"} on your board`,
  ].filter((c): c is string => !!c);
}

/** A picked suggestion → an AI idea. Title first (it becomes the card title), then the reason. */
export function ideaFromSuggestion(s: PlanSuggestion): NewIdea {
  const first = s.sources[0];
  return {
    kind: "ai",
    note: `${s.title}\nWhy: ${s.reason}`,
    platform: s.platform,
    format: s.format,
    tags: [],
    source_post_id: first?.id ?? null,
    source_snapshot: {
      saved_from: "plan",
      suggested_date: s.date,
      reason: s.reason,
      ...(first && {
        brand: first.brand,
        date: first.postedAt ?? undefined,
        url: first.url,
        likes: first.likes,
      }),
    },
  };
}

/** While Blip plans: Blip/Scanning with these lines, one after another (they loop). */
export const planLoadingLines = (period: string, hasPull = true) => [
  `Scanning the events in ${period}…`,
  // B5: without a saved pull Blip plans from the brand, not from competitors.
  hasPull ? "Checking what’s working for competitors…" : "Reading the brand’s pillars…",
  "Writing ideas…",
];
export const PLAN_LINE_MS = 2200;

// ───────────────────────────── how many ideas
/**
 * The count to start on, from competitors' rhythm on the client's platforms: the median brand's posts
 * per week on each (30-day pull, same rule as the server's platformCadence), summed, × the range's weeks
 * (Batch 5: it was × a month, snapped to 6 / 10 / 15). 3–30; no posts → 6. `perWeek` is said under it.
 */
export function suggestedPlanCount(
  posts: readonly { competitor_id: string; platform: string }[],
  platforms: readonly string[],
  days = 30,
  planDays = 30,
): { count: number; perWeek: number } {
  let perWeek = 0;
  for (const p of platforms) {
    const per = new Map<string, number>();
    for (const x of posts)
      if (x.platform === p) per.set(x.competitor_id, (per.get(x.competitor_id) ?? 0) + 1);
    const c = [...per.values()].sort((a, b) => a - b);
    const median = c.length
      ? c.length % 2
        ? c[(c.length - 1) / 2]
        : (c[c.length / 2 - 1] + c[c.length / 2]) / 2
      : 0;
    perWeek += median / (days / 7);
  }
  const count =
    perWeek > 0
      ? Math.min(PLAN_MAX_IDEAS, Math.max(PLAN_MIN_IDEAS, Math.round((perWeek * planDays) / 7)))
      : 6;
  return { count, perWeek: Math.round(perWeek * 10) / 10 };
}
