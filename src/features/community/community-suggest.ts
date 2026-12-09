// Blip's watch-term suggestions (Slice 19f, Figma 21b "Blip suggests…"; three groups since 10 Dec):
// - Your hashtags: the ones the client's own accounts use (self-audit, in the latest pull), with average engagement;
// - From competitors: the hashtags competitors used most in the latest pull, and rising ones (used more than in
//   the pull before; needs 2 pulls). Free: posts we already have. The client's own posts never count here;
// - Blip's ideas: hashtags and subreddits from the brand's pillars and voice (community-ideas, Groq; subreddits
//   checked first, only existing ones come back);
// - Google Trends: rising searches for a term, opt-in (5 credits, community-trends).
// Pure, tested in community-suggest.test.ts.
import { formatCompact, plural } from "../../lib/format";
import type { CommunityPlatform, TermKind } from "./community-rules";

/** A pulled post, as far as suggestions need it. Hashtags are lowercase without "#" (pull-logic). */
export type TagPost = {
  competitor_id: string;
  platform: string;
  hashtags: string[] | null;
  likes?: number | null;
  comments?: number | null;
};

export type SuggestionSource = "yours" | "competitors" | "rising" | "blip" | "trends";

export type Suggestion = {
  platform: CommunityPlatform;
  kind: TermKind;
  term: string;
  source: SuggestionSource;
  /** "4 posts · avg 120" · "12 posts" · "3 → 9 posts" · "Meal prep" · "Breakout" / "+250%" */
  detail: string;
  /** The numbers behind it (Worth watching's reasons, 11 Dec): posts now, posts in the pull before, average
   * likes + comments a post (yours). */
  posts?: number;
  was?: number;
  avg?: number;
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
      posts: c.posts,
      was,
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
      posts: c.posts,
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

/**
 * Your hashtags (10 Dec): every watchable hashtag on the client's own posts in the latest pull, most used
 * first, then the best average engagement (likes + comments per post). One post is enough here: it's what
 * the client has been using. Never one already watched.
 */
export function ownTags(
  latest: readonly TagPost[],
  selfIds: ReadonlySet<string>,
  watched: readonly { platform: string; kind: string; term: string }[],
  limit = 8,
): Suggestion[] {
  const skip = new Set(watched.map(keyOf));
  const out = new Map<
    string,
    { platform: CommunityPlatform; tag: string; posts: number; eng: number }
  >();
  for (const p of latest) {
    const platform = WATCHABLE[p.platform];
    if (!platform || !selfIds.has(p.competitor_id)) continue;
    for (const raw of new Set(p.hashtags ?? [])) {
      const tag = raw.toLowerCase();
      if (!VALID.test(tag) || TOO_BROAD.has(tag)) continue;
      const key = `${platform}:${tag}`;
      const c = out.get(key) ?? { platform, tag, posts: 0, eng: 0 };
      c.posts += 1;
      c.eng += (p.likes ?? 0) + (p.comments ?? 0);
      out.set(key, c);
    }
  }
  return [...out.values()]
    .map((c) => ({ ...c, avg: c.eng / c.posts }))
    .filter((c) => !skip.has(keyOf({ platform: c.platform, kind: "hashtag", term: c.tag })))
    .sort((a, b) => b.posts - a.posts || b.avg - a.avg || a.tag.localeCompare(b.tag))
    .slice(0, limit)
    .map((c) => ({
      platform: c.platform,
      kind: "hashtag" as const,
      term: c.tag,
      source: "yours" as const,
      detail: `${plural(c.posts, "post")} · avg ${formatCompact(c.avg)}`,
      posts: c.posts,
      avg: c.avg,
    }));
}

/** One of Blip's ideas (community_ideas.ideas). Subreddits come back only when they were checked and exist. */
export type Idea = {
  kind: "hashtag" | "subreddit";
  term: string;
  pillar: string;
  weekPosts?: number | null;
  members?: number | null;
};

/** An idea chip's stat: the subreddit's size or activity, else the pillar it fits (a hashtag has no free stat). */
export function ideaDetail(i: Idea): string {
  if (i.kind === "subreddit") {
    if (i.members) return `${formatCompact(i.members)} members`;
    if (typeof i.weekPosts === "number")
      return i.weekPosts >= 25 ? "25+ posts this week" : `${plural(i.weekPosts, "post")} this week`;
  }
  return i.pillar || "Fits the brand";
}

export const SOURCE_LABEL: Record<SuggestionSource, string> = {
  yours: "Yours",
  competitors: "Competitors",
  rising: "Rising",
  blip: "Blip",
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
