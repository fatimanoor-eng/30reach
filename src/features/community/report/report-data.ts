// Community week report (25d): the draft the team edits, the report it freezes into, the highlights and the
// checklist. Pure; tested in report-data.test.ts.
//
// What's live and what's saved:
//   - numbers and highlights' content come from the posts and logs (so a late "+ Log" or a new star shows at once);
//     the outcome and screenshot live on the post / log too;
//   - the draft row (community_reports.data) holds only the team's edits: highlight order, themes, post ideas,
//     next week;
//   - Freeze writes everything as it is into one JSON (FrozenReport). It never changes after that, and every view of
//     a frozen week (page, PDF, Slack) reads only it.
import type { Theme } from "../../../../supabase/functions/_shared/report-logic";
import type { CommunityPost } from "../community-feed";
import {
  type CommunityLog,
  type LogPlatform,
  PLATFORM_LABEL,
  type TimeEntry,
  weekLogs,
  weekNumbers,
  type WeekNumbers,
  weekPosts,
} from "./report-rules";

/** At most this many highlights go in the report (25d "4 of 5"). */
export const MAX_HIGHLIGHTS = 5;
export const NEXT_MAX = 600;
export const IDEA_MAX = 120;
export const MAX_IDEAS = 5;
export const MAX_RISING = 5;

export type DraftData = {
  /** Highlight keys ("post:{id}", "log:{id}") in the team's order; new stars go after them. */
  order?: string[];
  /** Blip's themes as the team edited them; undefined = none asked for yet. */
  themes?: Theme[];
  /** True once someone edited, removed or checked the themes (checklist: "Blip's draft, check it"). */
  themesChecked?: boolean;
  /** "Posts we should make". */
  ideas?: string[];
  /** "Next week". */
  next?: string;
  /** "Show hours to the client": the PDF and Slack text then say the week's total time. Off by default. */
  showHours?: boolean;
};

export type HighlightItem = {
  key: string;
  kind: "post" | "log";
  id: string;
  platform: LogPlatform;
  /** "r/Pageants", "@miss_texas_teen", "Instagram DM". */
  where: string;
  /** What they posted (posts only). */
  quote: string;
  /** What we wrote (the comment, or what the log says). */
  reply: string;
  /** The reply link (posts) or the log's link; none = no link. */
  url: string | null;
  outcome: string | null;
  /** community-shots path. */
  shot: string | null;
  /** When it counts: status_at (posts) or done_on (logs). */
  at: string;
};

export type FrozenHighlight = Omit<HighlightItem, "key" | "id" | "at">;

export type FrozenReport = {
  v: 1;
  client: string;
  /** The Monday, YYYY-MM-DD. */
  week: string;
  numbers: Omit<WeekNumbers, "people" | "minutesPeople"> & {
    people: { name: string; count: number }[];
    /** Time per person (team side only; the client sees at most the total). */
    minutesPeople: { name: string; minutes: number }[];
  };
  highlights: FrozenHighlight[];
  themes: Theme[];
  rising: { query: string; growth: string }[];
  ideas: string[];
  next: string;
  /** The total time goes in the PDF and Slack text (reports from before 15 Dec: false). */
  showHours: boolean;
  frozenBy: string;
  frozenAt: string;
};

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export function postWhere(p: Pick<CommunityPost, "platform" | "community" | "author">): string {
  if (p.platform === "reddit" && p.community) return `r/${p.community}`;
  if (p.author)
    return p.author.startsWith("@") || p.platform === "reddit" ? p.author : `@${p.author}`;
  return PLATFORM_LABEL[p.platform];
}

export function logWhere(l: Pick<CommunityLog, "platform" | "kind">): string {
  const platform = PLATFORM_LABEL[l.platform];
  if (l.kind === "dm") return l.platform === "other" ? "DM" : `${platform} DM`;
  if (l.kind === "group_post") return l.platform === "other" ? "Group post" : `${platform} group`;
  if (l.kind === "comment") return l.platform === "other" ? "Comment" : `${platform} comment`;
  return l.platform === "other" ? "Other" : platform;
}

/** The starred posts and logs of the week, in the team's order (then oldest first). */
export function weekHighlights(
  posts: readonly CommunityPost[],
  logs: readonly CommunityLog[],
  week: string,
  order: readonly string[] = [],
): HighlightItem[] {
  const items: HighlightItem[] = [
    ...weekPosts(posts, week)
      .filter((p) => p.highlight)
      .map((p) => ({
        key: `post:${p.id}`,
        kind: "post" as const,
        id: p.id,
        platform: p.platform,
        where: postWhere(p),
        quote: oneLine([p.title, p.body].filter((s) => s.trim()).join(" · ")),
        reply: (p.comment_text ?? "").trim(),
        url: p.reply_url,
        outcome: p.outcome,
        shot: p.shot_path,
        at: p.status_at!,
      })),
    ...weekLogs(logs, week)
      .filter((l) => l.highlight)
      .map((l) => ({
        key: `log:${l.id}`,
        kind: "log" as const,
        id: l.id,
        platform: l.platform,
        where: logWhere(l),
        quote: "",
        reply: l.what.trim(),
        url: l.url,
        outcome: l.outcome,
        shot: l.shot_path,
        at: `${l.done_on}T12:00:00`,
      })),
  ];
  const rank = (key: string) => {
    const i = order.indexOf(key);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  return items.sort((a, b) => rank(a.key) - rank(b.key) || a.at.localeCompare(b.at));
}

/** The new order after moving `key` up (-1) or down (+1); every current highlight is in it. */
export function moveHighlight(items: readonly HighlightItem[], key: string, by: -1 | 1): string[] {
  const keys = items.map((h) => h.key);
  const i = keys.indexOf(key);
  const j = i + by;
  if (i === -1 || j < 0 || j >= keys.length) return keys;
  [keys[i], keys[j]] = [keys[j], keys[i]];
  return keys;
}

const hasText = (s: string | null | undefined) => !!s && s.trim().length > 0;

export type CheckState = "done" | "todo";
/**
 * The report's section names, the same on the page, in the PDF and in Slack (plain words: the client reads them).
 * Section 1 is "Proof of work" for the team and "This week at a glance" in the PDF.
 */
export const SECTION = {
  proof: "Proof of work",
  proofClient: "This week at a glance",
  highlights: "This week’s highlights",
  themes: "What people asked about",
  ideas: "Ideas for next posts",
  next: "Next week’s focus",
} as const;

/** "Finalized by Sam on 15 Dec" (with the year when it isn't this year's). */
export function finalizedBy(name: string, at: string | null | undefined, now = new Date()): string {
  if (!at) return `Finalized by ${name}`;
  const d = new Date(at);
  const date = d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
  return `Finalized by ${name} on ${date}`;
}

export type CheckItem = { n: number; title: string; status: string; state: CheckState };

/** The checklist on the right of 25d ("This week's report"). Nothing in it blocks Freeze except an empty week. */
export function reportChecklist(o: {
  numbers: WeekNumbers;
  highlights: readonly HighlightItem[];
  draft: DraftData;
  rising: number;
}): CheckItem[] {
  const shown = o.highlights.slice(0, MAX_HIGHLIGHTS);
  const noOutcome = shown.filter((h) => !hasText(h.outcome)).length;
  const themes = o.draft.themes ?? [];
  const ideas = o.draft.ideas ?? [];
  return [
    {
      n: 1,
      title: SECTION.proof,
      status: o.numbers.replies ? "Done" : "No replies yet this week",
      state: o.numbers.replies ? "done" : "todo",
    },
    {
      n: 2,
      title: SECTION.highlights,
      status: !shown.length
        ? "Star your best replies"
        : noOutcome
          ? `Add what happened to ${noOutcome} ${noOutcome === 1 ? "highlight" : "highlights"}`
          : "Done",
      state: shown.length && !noOutcome ? "done" : "todo",
    },
    {
      n: 3,
      title: SECTION.themes,
      status: !themes.length
        ? "Ask Blip, or add a topic"
        : o.draft.themesChecked
          ? "Done"
          : "Blip wrote these. Read them over",
      state: themes.length && o.draft.themesChecked ? "done" : "todo",
    },
    {
      n: 4,
      title: SECTION.ideas,
      status: ideas.length || o.rising ? "Done" : "Add a post idea",
      state: ideas.length || o.rising ? "done" : "todo",
    },
    {
      n: 5,
      title: SECTION.next,
      status: hasText(o.draft.next) ? "Done" : "Write 2 or 3 lines",
      state: hasText(o.draft.next) ? "done" : "todo",
    },
  ];
}

/** Everything the report is made of, frozen as it is (25d Freeze). */
export function buildFrozen(o: {
  client: string;
  week: string;
  posts: readonly CommunityPost[];
  logs: readonly CommunityLog[];
  /** "+ Add time" entries. */
  time?: readonly TimeEntry[];
  draft: DraftData;
  rising: readonly { query: string; growth: string }[];
  personName: (id: string | null) => string;
  frozenBy: string;
  now?: Date;
}): FrozenReport {
  const numbers = weekNumbers(o.posts, o.logs, o.week, o.time);
  const highlights = weekHighlights(o.posts, o.logs, o.week, o.draft.order)
    .slice(0, MAX_HIGHLIGHTS)
    .map((item) => {
      const h: Partial<typeof item> = { ...item };
      delete h.key;
      delete h.id;
      delete h.at;
      return h as Omit<typeof item, "key" | "id" | "at">;
    })
    .map((h) => ({
      ...h,
      outcome: hasText(h.outcome) ? h.outcome!.trim() : null,
    }));
  return {
    v: 1,
    client: o.client,
    week: o.week,
    numbers: {
      ...numbers,
      // Counted from what goes in the report (only the first 5 highlights).
      highlights: highlights.length,
      repliedToUs: highlights.filter((h) => h.outcome).length,
      people: numbers.people.map((p) => ({ name: o.personName(p.id), count: p.count })),
      minutesPeople: numbers.minutesPeople.map((p) => ({
        name: o.personName(p.id),
        minutes: p.minutes,
      })),
    },
    highlights,
    themes: (o.draft.themes ?? []).filter((t) => t.title.trim()),
    rising: o.rising.slice(0, MAX_RISING).map((r) => ({ query: r.query, growth: r.growth })),
    ideas: (o.draft.ideas ?? []).map((i) => i.trim()).filter(Boolean),
    next: (o.draft.next ?? "").trim(),
    showHours: !!o.draft.showHours && numbers.minutes > 0,
    frozenBy: o.frozenBy,
    frozenAt: (o.now ?? new Date()).toISOString(),
  };
}

/** A frozen report as the page reads it, or null if it isn't one we know (version check). */
export function readFrozen(data: unknown): FrozenReport | null {
  const r = data as Partial<FrozenReport> | null;
  if (!r || r.v !== 1 || !r.numbers || !Array.isArray(r.highlights)) return null;
  return {
    ...r,
    // Reports finalized before time tracking (15 Dec) have no hours.
    numbers: {
      ...r.numbers,
      minutes: r.numbers.minutes ?? 0,
      minutesDays: r.numbers.minutesDays ?? [0, 0, 0, 0, 0, 0, 0],
      minutesPeople: r.numbers.minutesPeople ?? [],
    },
    showHours: !!r.showHours,
    themes: r.themes ?? [],
    rising: r.rising ?? [],
    ideas: r.ideas ?? [],
    next: r.next ?? "",
  } as FrozenReport;
}

/** The rising searches for the report: every check of the last 7 days, breakouts first, then highest growth. */
export function risingForReport(
  checks: readonly { rising: { query: string; growth: string; breakout: boolean }[] }[],
): { query: string; growth: string }[] {
  const seen = new Set<string>();
  const all: { query: string; growth: string; breakout: boolean; n: number }[] = [];
  for (const c of checks)
    for (const r of c.rising) {
      const k = r.query.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      all.push({ ...r, n: Number.parseInt(r.growth.replace(/[^\d]/g, ""), 10) || 0 });
    }
  return all
    .sort((a, b) => Number(b.breakout) - Number(a.breakout) || b.n - a.n)
    .slice(0, MAX_RISING)
    .map(({ query, growth }) => ({ query, growth }));
}
