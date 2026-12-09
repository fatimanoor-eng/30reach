// Blip's watch-term suggestions (Slice 19f, Figma 21b "Blip suggests…"): real data only, never AI.
// - Competitors: the hashtags competitors used most in the latest pull (free: posts we already have);
// - Rising: hashtags used more in the latest pull than the one before (free, needs 2 pulls);
// - Google Trends: rising searches for a term, opt-in (5 credits, community-trends).
// The client's own account (self-audit) never counts. Pure, tested in community-suggest.test.ts.
import type { CommunityPlatform, TermKind } from "./community-rules";

/** A pulled post, as far as suggestions need it. Hashtags are lowercase without "#" (pull-logic). */
export type TagPost = {
  competitor_id: string;
  platform: string;
  hashtags: string[] | null;
};

export type SuggestionSource = "competitors" | "rising" | "trends";

export type Suggestion = {
  platform: CommunityPlatform;
  kind: TermKind;
  term: string;
  source: SuggestionSource;
  /** "12 posts" · "3 → 9 posts" · "Breakout" / "+250%" */
  detail: string;
};

/** Pulled platforms whose hashtags Community can watch. */
const WATCHABLE: Record<string, CommunityPlatform> = {
  instagram: "instagram",
  tiktok: "tiktok",
  x: "x",
};

/** Hashtags that say nothing about a topic (they'd find every post on the platform). */
const TOO_BROAD = new Set([
  "fyp",
  "foryou",
  "foryoupage",
  "viral",
  "trending",
  "explore",
  "explorepage",
  "reels",
  "reel",
  "instagood",
  "instagram",
  "tiktok",
  "love",
  "follow",
  "like",
  "likeforlike",
  "ad",
  "sponsored",
  "partner",
]);

/** A tag must be on at least this many posts to be suggested (one post is noise). */
export const MIN_POSTS = 2;
const VALID = /^[\p{L}\p{N}_]{2,60}$/u;

type Count = { platform: CommunityPlatform; tag: string; posts: number; brands: Set<string> };

function countTags(posts: readonly TagPost[], selfIds: ReadonlySet<string>): Map<string, Count> {
  const out = new Map<string, Count>();
  for (const p of posts) {
    const platform = WATCHABLE[p.platform];
    if (!platform || selfIds.has(p.competitor_id)) continue;
    for (const raw of new Set(p.hashtags ?? [])) {
      const tag = raw.toLowerCase();
      if (!VALID.test(tag) || TOO_BROAD.has(tag)) continue;
      const key = `${platform}:${tag}`;
      const c = out.get(key) ?? { platform, tag, posts: 0, brands: new Set<string>() };
      c.posts += 1;
      c.brands.add(p.competitor_id);
      out.set(key, c);
    }
  }
  return out;
}

const posts = (n: number) => `${n} ${n === 1 ? "post" : "posts"}`;

/**
 * Rising: used on at least MIN_POSTS posts now and at least twice as often as in the pull before (or new).
 * Fastest growth first, then most used. Needs both pulls; none without a previous one.
 */
export function risingTags(
  latest: readonly TagPost[],
  previous: readonly TagPost[] | null,
  selfIds: ReadonlySet<string>,
  limit = 6,
): Suggestion[] {
  if (!previous || previous.length === 0) return [];
  const now = countTags(latest, selfIds);
  const before = countTags(previous, selfIds);
  return [...now.values()]
    .map((c) => ({ c, was: before.get(`${c.platform}:${c.tag}`)?.posts ?? 0 }))
    .filter(({ c, was }) => c.posts >= MIN_POSTS && c.posts >= was * 2)
    .sort(
      (a, b) =>
        b.c.posts / Math.max(1, b.was) - a.c.posts / Math.max(1, a.was) ||
        b.c.posts - a.c.posts ||
        a.c.tag.localeCompare(b.c.tag),
    )
    .slice(0, limit)
    .map(({ c, was }) => ({
      platform: c.platform,
      kind: "hashtag" as const,
      term: c.tag,
      source: "rising" as const,
      detail: was === 0 ? `new · ${posts(c.posts)}` : `${was} → ${posts(c.posts)}`,
    }));
}

/** Most used by competitors in the latest pull (on 2+ posts), most posts first. */
export function topCompetitorTags(
  latest: readonly TagPost[],
  selfIds: ReadonlySet<string>,
  limit = 8,
): Suggestion[] {
  return [...countTags(latest, selfIds).values()]
    .filter((c) => c.posts >= MIN_POSTS)
    .sort(
      (a, b) => b.posts - a.posts || b.brands.size - a.brands.size || a.tag.localeCompare(b.tag),
    )
    .slice(0, limit)
    .map((c) => ({
      platform: c.platform,
      kind: "hashtag" as const,
      term: c.tag,
      source: "competitors" as const,
      detail: posts(c.posts),
    }));
}

const keyOf = (t: { platform: string; kind: string; term: string }) =>
  `${t.platform}:${t.kind}:${t.term.toLowerCase()}`;

/**
 * The chips under "Blip suggests" (21b): rising first, then most used; each term once (rising wins), none
 * already on the watchlist.
 */
export function suggestions(
  latest: readonly TagPost[],
  previous: readonly TagPost[] | null,
  selfIds: ReadonlySet<string>,
  watched: readonly { platform: string; kind: string; term: string }[],
): Suggestion[] {
  const skip = new Set(watched.map(keyOf));
  const out: Suggestion[] = [];
  for (const s of [
    ...risingTags(latest, previous, selfIds),
    ...topCompetitorTags(latest, selfIds),
  ]) {
    const k = keyOf(s);
    if (skip.has(k)) continue;
    skip.add(k);
    out.push(s);
  }
  return out;
}

/**
 * After a competitor pull (19f): the one hashtag worth a toast. Newly rising (rising, and not already
 * offered for this client), not watched. Null when there's nothing new.
 */
export function newlyRising(
  latest: readonly TagPost[],
  previous: readonly TagPost[] | null,
  selfIds: ReadonlySet<string>,
  watched: readonly { platform: string; kind: string; term: string }[],
  offered: ReadonlySet<string>,
): Suggestion | null {
  const skip = new Set(watched.map(keyOf));
  return (
    risingTags(latest, previous, selfIds).find(
      (s) => !skip.has(keyOf(s)) && !offered.has(keyOf(s)),
    ) ?? null
  );
}

export const suggestionKey = keyOf;

export const SOURCE_LABEL: Record<SuggestionSource, string> = {
  competitors: "Competitors",
  rising: "Rising",
  trends: "Google Trends",
};

/** The toast after a pull (Fatima, 9 Dec). */
export const risingToastTitle = (tag: string) =>
  `#${tag} is rising in competitors’ posts. Watch it in Community?`;

// ───────────────────────────────────────────── Google Trends (opt-in, shared by the team for 7 days)

export type TrendsCheck = {
  keyword: string;
  rising: { query: string; growth: string; breakout: boolean }[];
  lowVolume: boolean;
  creditsUsed: number;
  checkedAt: string;
  /** Who ran it (community_trends.checked_by); null from the function's own answer. */
  checkedBy?: string | null;
};

export const TRENDS_COST = 5;
export const TRENDS_KEEP_DAYS = 7;

/** The keyword offered for Google Trends: the first phrase on the watchlist, else the first hashtag. */
export function trendsKeyword(
  watched: readonly { kind: TermKind; term: string }[],
  fallback: string | null = null,
): string {
  const phrase = watched.find((t) => t.kind === "search");
  const tag = watched.find((t) => t.kind === "hashtag");
  return phrase?.term ?? tag?.term ?? fallback ?? "";
}

/**
 * The keyword as community-trends saves it (mirror of trends-logic.ts › parseTrendsInput): no #, r/, quotes or
 * commas, single spaces, lower case. "" when it isn't 2–60 characters.
 */
export function trendsKeyFor(raw: string): string {
  const k = raw
    .trim()
    .replace(/^[#"“”']+|["“”']+$/g, "")
    .replace(/^r\//i, "")
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return k.length >= 2 && k.length <= 60 ? k : "";
}

/** A saved check is still shared (7 days, the spike's verdict). */
export function trendsFresh(check: TrendsCheck | null, now = Date.now()): check is TrendsCheck {
  return !!check && now - Date.parse(check.checkedAt) < TRENDS_KEEP_DAYS * 86_400_000;
}
