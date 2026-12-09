// The watchlist page (Figma 21c "Community · watchlist (refined)", 11 Dec). Pure rules, tested in
// community-watch.test.ts:
// - Add: what kind of term was typed, and which platforms it's watched on (picked from the term, editable);
// - Watching: one row per term (the database keeps one watch term per platform underneath);
// - the footer's cost per Find posts;
// - Worth watching: one ranked list of suggestions with a plain-English reason each.
import { formatCompact, plural } from "../../lib/format";
import { foundBy, type CommunityPost } from "./community-feed";
import {
  COMMUNITY_PLATFORMS,
  type CommunityPlatform,
  estimateCredits,
  PAGE_COST,
  platformList,
  REDDIT_HINT,
  sortOf,
  SORTS,
  type TermKind,
  type TermSort,
  type WatchTerm,
} from "./community-rules";
import type { Idea, Suggestion } from "./community-suggest";

// ───────────────────────────────────────────── Add

/** What the add box holds: a hashtag (# or one word), a community (r/…), a phrase (several words or quotes). */
export type InputKind = "empty" | "hashtag" | "subreddit" | "phrase";

const SUBREDDIT_START = /^(?:https?:\/\/(?:www\.|old\.)?reddit\.com)?\/?r\//i;

export function inputKind(raw: string): InputKind {
  const text = raw.trim();
  if (!text) return "empty";
  if (SUBREDDIT_START.test(text)) return "subreddit";
  if (text.startsWith("#")) return "hashtag";
  if (/^["“”']/.test(text) || /\s/.test(text)) return "phrase";
  return "hashtag";
}

/** One bare word is a hashtag: "glp1tips" → "#glp1tips", so it's the same term on every platform. */
export function normalizeInput(raw: string): string {
  const text = raw.trim();
  return inputKind(text) === "hashtag" && !text.startsWith("#") ? `#${text}` : text;
}

/** Which platforms can watch each kind of term (KINDS, turned around). */
export const WHERE: Record<TermKind, readonly CommunityPlatform[]> = {
  hashtag: ["instagram", "tiktok", "x"],
  subreddit: ["reddit"],
  search: ["tiktok", "reddit", "x"],
};

const KIND_OF_INPUT: Record<Exclude<InputKind, "empty">, TermKind> = {
  hashtag: "hashtag",
  subreddit: "subreddit",
  phrase: "search",
};

/** The platforms a term can be watched on; before anything is typed, all of them. */
export function possiblePlatforms(kind: InputKind): readonly CommunityPlatform[] {
  return kind === "empty" ? COMMUNITY_PLATFORMS : WHERE[KIND_OF_INPUT[kind]];
}

/**
 * Picked by themselves from what's typed (21c): # → Instagram and TikTok; r/ → Reddit only; a phrase →
 * TikTok and Reddit. X is never picked by itself: all X terms share one 5-credit search.
 */
export const AUTO_PLATFORMS: Record<InputKind, readonly CommunityPlatform[]> = {
  empty: ["instagram", "tiktok"],
  hashtag: ["instagram", "tiktok"],
  subreddit: ["reddit"],
  phrase: ["tiktok", "reddit"],
};

/** The line under "Watch on" (21c). */
export const INPUT_HINT: Record<InputKind, string> = {
  empty: "Hashtags work on Instagram, TikTok and X. For Reddit, type r/community or a phrase.",
  hashtag: "Hashtags work on Instagram, TikTok and X. For Reddit, type r/community or a phrase.",
  subreddit: "Communities (r/…) are on Reddit only.",
  phrase: "Phrases work on TikTok, Reddit and X. Instagram only watches hashtags.",
};

/** Why a "Watch on" pill is off limits for what's typed (its tooltip). */
export function blockedWhy(kind: InputKind, platform: CommunityPlatform): string | null {
  if (possiblePlatforms(kind).includes(platform)) return null;
  if (kind === "hashtag") return REDDIT_HINT;
  if (kind === "subreddit") return "Communities (r/…) are on Reddit only.";
  return "Instagram only watches hashtags (one word, no spaces).";
}

// ───────────────────────────────────────────── Watching: one row per term

export type WatchSlot = {
  id: string;
  sort: TermSort;
  notFound: boolean;
};

export type WatchRow = {
  /** "hashtag:glp1" */
  key: string;
  kind: TermKind;
  term: string;
  /** Where it's watched, by platform (one watch term each). */
  on: Partial<Record<CommunityPlatform, WatchSlot>>;
  /** Newest / Top for the row: what its platforms that can sort use. */
  sort: TermSort;
  /** Can any of its platforms show Top? (Instagram hashtags can't.) */
  canTop: boolean;
  source: "person" | "blip";
};

type TermLike = WatchTerm & {
  sort?: TermSort | null;
  source?: "person" | "blip";
  status?: string;
};

export const rowKey = (t: { kind: string; term: string }) => `${t.kind}:${t.term.toLowerCase()}`;

/** The saved watch terms as rows, in the order they were first added. */
export function watchRows(terms: readonly TermLike[]): WatchRow[] {
  const rows = new Map<string, WatchRow>();
  for (const t of terms) {
    const key = rowKey(t);
    const row = rows.get(key) ?? {
      key,
      kind: t.kind,
      term: t.term,
      on: {},
      sort: "newest" as TermSort,
      canTop: false,
      source: "person" as const,
    };
    row.on[t.platform] = {
      id: t.id,
      sort: sortOf({ platform: t.platform, sort: t.sort ?? undefined }),
      notFound: t.status === "not_found",
    };
    if (t.source === "blip") row.source = "blip";
    rows.set(key, row);
  }
  for (const row of rows.values()) {
    const sorting = onPlatforms(row).filter((p) => SORTS[p].includes("top"));
    row.canTop = sorting.length > 0;
    row.sort = sorting.length ? row.on[sorting[0]]!.sort : "newest";
  }
  return [...rows.values()];
}

/** The platforms a row is watched on, in the usual order. */
export const onPlatforms = (row: WatchRow): CommunityPlatform[] =>
  COMMUNITY_PLATFORMS.filter((p) => row.on[p]);

/** The watch terms to change for Newest / Top on a row: the ones that can sort that way and don't yet. */
export function resortIds(row: WatchRow, sort: TermSort): { id: string; sort: TermSort }[] {
  return onPlatforms(row)
    .filter((p) => SORTS[p].includes(sort) && row.on[p]!.sort !== sort)
    .map((p) => ({ id: row.on[p]!.id, sort }));
}

/** "New this week": posts the row's terms found in the last 7 days (any status). */
export function newThisWeek(
  posts: readonly CommunityPost[],
  row: WatchRow,
  now: Date = new Date(),
): number {
  const since = now.getTime() - 7 * 86_400_000;
  return posts.filter(
    (p) =>
      Date.parse(p.first_found_at) >= since &&
      onPlatforms(row).some((platform) => foundBy(p, { platform, kind: row.kind, term: row.term })),
  ).length;
}

// ───────────────────────────────────────────── the footer's cost

/**
 * "About 8 credits per Find posts" · "1 each on Instagram, TikTok and Reddit, 5 for all X terms" (21c).
 * X: one search for all X terms per sort (Newest and Top are two).
 */
export function costBreakdown(
  terms: readonly { platform: CommunityPlatform; sort?: TermSort | null }[],
): { head: string; detail: string } {
  if (terms.length === 0) return { head: "Add a term to find posts", detail: "" };
  const total = estimateCredits(terms);
  const paged = COMMUNITY_PLATFORMS.filter((p) => p !== "x" && terms.some((t) => t.platform === p));
  const xSorts = new Set(terms.filter((t) => t.platform === "x").map(sortOf)).size;
  const parts = [
    paged.length ? `1 each on ${platformList(paged)}` : "",
    xSorts === 1
      ? `${PAGE_COST.x} for all X terms`
      : xSorts === 2
        ? `${PAGE_COST.x * 2} for X (one search for Newest, one for Top)`
        : "",
  ].filter(Boolean);
  return {
    head: `About ${plural(total, "credit")} per Find posts`,
    detail: parts.join(", "),
  };
}

// ───────────────────────────────────────────── Worth watching

export type WorthFilter = "all" | "yours" | "competitors" | "blip";
export type WorthSource = Exclude<WorthFilter, "all">;

export type WorthItem = {
  key: string;
  kind: "hashtag" | "subreddit";
  term: string;
  /** Where it was seen (yours / competitors) or where it would be watched (Blip). */
  platforms: CommunityPlatform[];
  source: WorthSource;
  /** "Competitors used it 4 times in the latest pull, up from 1" */
  reason: string;
  /** Rising: the reason shows in green. */
  up: boolean;
};

const times = (n: number) => plural(n, "time");

/** A subreddit idea's size or activity: "12.4K members" · "25+ posts this week" · null. */
function subredditStat(i: Idea): string | null {
  if (i.members) return `${formatCompact(i.members)} members`;
  if (typeof i.weekPosts === "number")
    return i.weekPosts >= 25 ? "25+ posts this week" : `${plural(i.weekPosts, "post")} this week`;
  return null;
}

export function ideaReason(i: Idea): string {
  if (i.kind === "subreddit") {
    const stat = subredditStat(i);
    return `${i.pillar ? `A community about ${i.pillar}` : "An active community"}${stat ? `, ${stat}` : ""}`;
  }
  return i.pillar ? `Blip’s idea for ${i.pillar}` : "Blip’s idea from the brand’s pillars";
}

/**
 * One ranked list from the three sources (21c "Picked from real data, best first"):
 * 1. rising in competitors' posts (fastest growth first);
 * 2. the client's own hashtags, best engagement first ("Your best hashtag: …");
 * 3. Blip's subreddits, checked to exist, most active first;
 * 4. competitors' most used hashtags;
 * 5. Blip's hashtag ideas (no data behind them yet).
 * A term shows once (the same hashtag on several platforms is one row) and never when it's already watched.
 */
export function worthWatching({
  yours,
  competitors,
  ideas,
  watched,
}: {
  yours: readonly Suggestion[];
  competitors: readonly Suggestion[];
  ideas: readonly Idea[];
  watched: readonly { kind: string; term: string }[];
}): WorthItem[] {
  const skip = new Set(watched.map(rowKey));
  const byAvg = [...yours].sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0));
  const best = byAvg[0];
  const rising = competitors.filter((s) => s.source === "rising");
  const most = competitors.filter((s) => s.source !== "rising");
  const subs = ideas
    .filter((i) => i.kind === "subreddit")
    .sort((a, b) => (b.members ?? b.weekPosts ?? 0) - (a.members ?? a.weekPosts ?? 0));

  const fromTag = (s: Suggestion, source: WorthSource, reason: string, up = false) => ({
    key: rowKey({ kind: s.kind, term: s.term }),
    kind: "hashtag" as const,
    term: s.term,
    platforms: [s.platform],
    source,
    reason,
    up,
  });
  const ranked: WorthItem[] = [
    ...rising.map((s) =>
      fromTag(
        s,
        "competitors",
        s.was
          ? `Competitors used it ${times(s.posts ?? 0)} in the latest pull, up from ${s.was}`
          : `New in competitors’ posts: used ${times(s.posts ?? 0)} in the latest pull`,
        true,
      ),
    ),
    ...byAvg.map((s) =>
      fromTag(
        s,
        "yours",
        s === best && (s.avg ?? 0) > 0
          ? `Your best hashtag: ${formatCompact(s.avg ?? 0)} likes and comments per post`
          : `On ${s.posts ?? 1} of your posts, ${formatCompact(s.avg ?? 0)} likes and comments per post`,
      ),
    ),
    ...subs.map((i) => ({
      key: rowKey(i),
      kind: "subreddit" as const,
      term: i.term,
      platforms: ["reddit" as const],
      source: "blip" as const,
      reason: ideaReason(i),
      up: false,
    })),
    ...most.map((s) =>
      fromTag(s, "competitors", `Competitors used it ${times(s.posts ?? 0)} in the latest pull`),
    ),
    ...ideas
      .filter((i) => i.kind === "hashtag")
      .map((i) => ({
        key: rowKey(i),
        kind: "hashtag" as const,
        term: i.term,
        platforms: [...AUTO_PLATFORMS.hashtag],
        source: "blip" as const,
        reason: ideaReason(i),
        up: false,
      })),
  ];

  const out = new Map<string, WorthItem>();
  for (const item of ranked) {
    if (skip.has(item.key)) continue;
    const seen = out.get(item.key);
    if (seen) {
      // The same hashtag seen on another platform: one row, watched on both.
      if (seen.source === item.source)
        seen.platforms = COMMUNITY_PLATFORMS.filter(
          (p) => seen.platforms.includes(p) || item.platforms.includes(p),
        );
      continue;
    }
    out.set(item.key, { ...item, platforms: [...item.platforms] });
  }
  return [...out.values()];
}

export const filterWorth = (list: readonly WorthItem[], filter: WorthFilter) =>
  filter === "all" ? [...list] : list.filter((i) => i.source === filter);

/** The source tag on a watched row (21c "Yours" · "Rising" · "Blip"), or null for a person's own term. */
export function rowTag(
  row: WatchRow,
  own: ReadonlySet<string>,
  rising: ReadonlySet<string>,
): "Yours" | "Rising" | "Blip" | null {
  if (row.kind === "hashtag" && own.has(row.term.toLowerCase())) return "Yours";
  if (row.kind === "hashtag" && rising.has(row.term.toLowerCase())) return "Rising";
  return row.source === "blip" ? "Blip" : null;
}
