// Community (Slice 19, Figma 21a / 21b / M21). Pure rules, tested in community-rules.test.ts.
// Mirrors supabase/functions/_shared/community-logic.ts (kept in sync by hand; the test compares both).

export type CommunityPlatform = "instagram" | "tiktok" | "reddit" | "x";
export type TermKind = "hashtag" | "search" | "subreddit";
export type WatchTerm = { id: string; platform: CommunityPlatform; kind: TermKind; term: string };

export const COMMUNITY_PLATFORMS: readonly CommunityPlatform[] = [
  "instagram",
  "tiktok",
  "reddit",
  "x",
];

/** Which kinds each platform can watch (the spike's sources). */
export const KINDS: Record<CommunityPlatform, readonly TermKind[]> = {
  instagram: ["hashtag"],
  tiktok: ["hashtag", "search"],
  reddit: ["subreddit", "search"],
  x: ["hashtag", "search"],
};

/**
 * Credits per page (the team's price, measured 8 Dec): ScrapeCreators 1 for Instagram / TikTok / Reddit;
 * AnyAPI 5 for X, one OR search for all of a client's X terms (also when empty).
 */
export const PAGE_COST: Record<CommunityPlatform, number> = {
  instagram: 1,
  tiktok: 1,
  reddit: 1,
  x: 5,
};
export const MAX_TERMS = 20;

/** '#hashtag' · 'r/subreddit' · '"a phrase"' (chips, "Found via", found_via). */
export function termLabel(t: { kind: TermKind; term: string }): string {
  if (t.kind === "hashtag") return `#${t.term}`;
  if (t.kind === "subreddit") return `r/${t.term}`;
  return `"${t.term}"`;
}

export type ParsedTerm =
  | { ok: true; platform: CommunityPlatform; kind: TermKind; term: string }
  | { ok: false; error: string };

const HASHTAG = /^[\p{L}\p{N}_]{1,60}$/u;
const SUBREDDIT = /^[A-Za-z0-9_]{2,21}$/;

/**
 * What a person typed, for the platform picked:
 * - `r/name`, `/r/name` or a reddit.com/r/… link → a subreddit (switches to Reddit by itself);
 * - `#tag` → a hashtag (not on Reddit);
 * - one word → a hashtag on Instagram, else a search term;
 * - several words (quotes optional) → a search term (not on Instagram).
 */
export function parseTerm(platform: CommunityPlatform, raw: string): ParsedTerm {
  const text = raw.trim().replace(/\s+/g, " ");
  if (!text) return { ok: false, error: "Type a hashtag, search term or subreddit." };

  const sub = text.match(/^(?:https?:\/\/(?:www\.|old\.)?reddit\.com)?\/?r\/([^/\s?#]+)\/?$/i);
  if (sub) {
    return SUBREDDIT.test(sub[1])
      ? { ok: true, platform: "reddit", kind: "subreddit", term: sub[1] }
      : { ok: false, error: "That isn’t a subreddit name (letters, numbers and _ only)." };
  }

  if (text.startsWith("#")) {
    const tag = text.slice(1);
    if (platform === "reddit") {
      return {
        ok: false,
        error: "Reddit has no hashtags. Try a subreddit (r/…) or a search term.",
      };
    }
    return HASHTAG.test(tag)
      ? { ok: true, platform, kind: "hashtag", term: tag }
      : { ok: false, error: "A hashtag is one word: letters, numbers and _ only." };
  }

  const phrase = text.replace(/^["“”']+|["“”']+$/g, "").trim();
  if (!phrase) return { ok: false, error: "Type a hashtag, search term or subreddit." };
  if (platform === "instagram") {
    return HASHTAG.test(phrase)
      ? { ok: true, platform, kind: "hashtag", term: phrase }
      : { ok: false, error: "Instagram can only watch hashtags (one word, no spaces)." };
  }
  if (phrase.length > 80) return { ok: false, error: "Keep a search term under 80 characters." };
  return { ok: true, platform, kind: "search", term: phrase };
}

/** Same term (case ignored), as the database's unique index sees it. */
export function sameTerm(a: Omit<WatchTerm, "id">, b: Omit<WatchTerm, "id">): boolean {
  return (
    a.platform === b.platform && a.kind === b.kind && a.term.toLowerCase() === b.term.toLowerCase()
  );
}

/** One page per term per Find posts; all X terms share one search. */
export function estimateCredits(terms: readonly { platform: CommunityPlatform }[]): number {
  const hasX = terms.some((t) => t.platform === "x");
  return (
    terms.filter((t) => t.platform !== "x").reduce((sum, t) => sum + PAGE_COST[t.platform], 0) +
    (hasX ? PAGE_COST.x : 0)
  );
}

export const COMMUNITY_PLATFORM_NAME: Record<CommunityPlatform, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  reddit: "Reddit",
  x: "X",
};

/**
 * Placeholder in the term input: what this platform can watch. Generic on purpose (Fatima, 8 Dec): never a
 * fixed brand or topic; examples from the client's own data (pillars) arrive with Blip's suggestions (19f).
 */
export const TERM_HINT: Record<CommunityPlatform, string> = {
  instagram: "e.g. #hashtag",
  tiktok: "e.g. #hashtag or a phrase",
  reddit: "e.g. r/subreddit or a phrase",
  x: "e.g. #hashtag or a phrase",
};

/**
 * Under the input while X is picked (spike, 8 Dec): a single word on X finds stock talk and news, an exact
 * phrase finds people.
 */
export const X_HINT = "X works best with exact phrases.";

/** "4 picked · about 8 credits each time you find posts" (21b footer). */
export function watchlistCostLine(terms: readonly { platform: CommunityPlatform }[]): string {
  if (terms.length === 0) return "Pick at least one to find posts";
  const credits = estimateCredits(terms);
  return `${terms.length} picked · about ${credits} ${credits === 1 ? "credit" : "credits"} each time you find posts`;
}
