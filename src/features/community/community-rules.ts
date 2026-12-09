// Community (Slice 19, Figma 21a / 21b / M21). Pure rules, tested in community-rules.test.ts.
// Mirrors supabase/functions/_shared/community-logic.ts (kept in sync by hand; the test compares both).

export type CommunityPlatform = "instagram" | "tiktok" | "reddit" | "x";
export type TermKind = "hashtag" | "search" | "subreddit";
/** Which posts a Find posts asks for, per term (10 Dec): the newest, or the top of the last week. */
export type TermSort = "newest" | "top";
export type WatchTerm = {
  id: string;
  platform: CommunityPlatform;
  kind: TermKind;
  term: string;
  /** Missing = newest. */
  sort?: TermSort;
};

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

/** Which sorts each platform's source can do (mirror). Instagram's hashtag page has no sort: newest only. */
export const SORTS: Record<CommunityPlatform, readonly TermSort[]> = {
  instagram: ["newest"],
  tiktok: ["newest", "top"],
  reddit: ["newest", "top"],
  x: ["newest", "top"],
};

/** The sort a term is fetched with: its own when the platform can do it, else newest. */
export const sortOf = (t: { platform: CommunityPlatform; sort?: TermSort | null }): TermSort =>
  t.sort && SORTS[t.platform].includes(t.sort) ? t.sort : "newest";

export const SORT_LABEL: Record<TermSort, string> = { newest: "Newest", top: "Top" };

/** The ⓘ next to Newest / Top on the watchlist. */
export const SORT_TIP =
  "Newest: the latest posts for this term, best for joining in early. Top: the most liked posts of the past week, best for seeing what works. Instagram hashtags only list newest. On X each choice is its own search (5 credits each).";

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
    if (platform === "reddit") return { ok: false, error: REDDIT_HINT };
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

/** Under the input while Reddit is picked, and the reason a #tag isn't added there (Fatima, 9 Dec). */
export const REDDIT_HINT = "Reddit uses communities (r/…) or phrases, not hashtags.";

export type ParsedOk = Extract<ParsedTerm, { ok: true }>;
export type MultiParsed =
  | { ok: true; terms: ParsedOk[]; skipped: { platform: CommunityPlatform; why: string }[] }
  | { ok: false; error: string };

/**
 * One term on several platforms at once (Fatima, 9 Dec): one watch term per platform underneath.
 * - `r/name` is a subreddit: Reddit only, whatever is ticked;
 * - anything else goes to every ticked platform that can watch it; the others are skipped, with why
 *   ("#tag" on Reddit, a phrase on Instagram); nothing fits → the first reason is the error.
 */
export function parseTermOn(platforms: readonly CommunityPlatform[], raw: string): MultiParsed {
  if (/^\s*(?:https?:\/\/(?:www\.|old\.)?reddit\.com)?\/?r\//i.test(raw)) {
    const one = parseTerm("reddit", raw);
    return one.ok ? { ok: true, terms: [one], skipped: [] } : one;
  }
  if (platforms.length === 0) return { ok: false, error: "Tick at least one platform." };
  const terms: ParsedOk[] = [];
  const skipped: { platform: CommunityPlatform; why: string }[] = [];
  for (const p of COMMUNITY_PLATFORMS.filter((x) => platforms.includes(x))) {
    const one = parseTerm(p, raw);
    if (one.ok) terms.push(one);
    else skipped.push({ platform: p, why: one.error });
  }
  if (terms.length === 0) return { ok: false, error: skipped[0].why };
  return { ok: true, terms, skipped };
}

/** "Instagram, TikTok and X" */
export function platformList(platforms: readonly CommunityPlatform[]): string {
  const names = platforms.map((p) => COMMUNITY_PLATFORM_NAME[p]);
  return names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The muted line after adding: where it went and why a ticked platform was left out. */
export function addedLine(r: Extract<MultiParsed, { ok: true }>): string {
  if (r.skipped.length === 0) return "";
  const on = platformList(r.terms.map((t) => t.platform));
  const off = r.skipped
    .map((s) =>
      s.platform === "reddit"
        ? "Reddit uses communities (r/…) or phrases"
        : s.platform === "instagram"
          ? "Instagram only watches one-word hashtags"
          : `${COMMUNITY_PLATFORM_NAME[s.platform]}: ${s.why.replace(/\.$/, "")}`,
    )
    .join("; ");
  return `Added on ${on}. ${off}.`;
}

/** Same term (case ignored), as the database's unique index sees it. */
export function sameTerm(a: Omit<WatchTerm, "id">, b: Omit<WatchTerm, "id">): boolean {
  return (
    a.platform === b.platform && a.kind === b.kind && a.term.toLowerCase() === b.term.toLowerCase()
  );
}

/** One page per term per Find posts; X terms share one search per sort (Newest and Top: two searches). */
export function estimateCredits(
  terms: readonly { platform: CommunityPlatform; sort?: TermSort | null }[],
): number {
  const xSorts = new Set(terms.filter((t) => t.platform === "x").map(sortOf));
  return (
    terms.filter((t) => t.platform !== "x").reduce((sum, t) => sum + PAGE_COST[t.platform], 0) +
    xSorts.size * PAGE_COST.x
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

/** Placeholder for the platforms ticked: only Reddit → its own hint; only Instagram → hashtags. Never a topic. */
export function termHintFor(platforms: readonly CommunityPlatform[]): string {
  if (platforms.length === 1) return TERM_HINT[platforms[0]];
  if (platforms.length === 0) return "e.g. #hashtag, a phrase or r/subreddit";
  return platforms.includes("reddit")
    ? "e.g. #hashtag, a phrase or r/subreddit"
    : "e.g. #hashtag or a phrase";
}

/** "4 picked · about 8 credits each time you find posts" (21b footer). */
export function watchlistCostLine(
  terms: readonly { platform: CommunityPlatform; sort?: TermSort | null }[],
): string {
  if (terms.length === 0) return "Pick at least one to find posts";
  const credits = estimateCredits(terms);
  return `${terms.length} picked · about ${credits} ${credits === 1 ? "credit" : "credits"} each time you find posts`;
}
