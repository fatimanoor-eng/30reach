// Community (Slice 19; spike: INTEGRATIONS.md › Community spike). Pure rules shared by community-start /
// community-task / community-finish, tested in community-logic.test.ts. The browser mirrors termLabel,
// parseTerm and estimateCredits in src/features/community/community-rules.ts (kept in sync by hand; the test
// there compares both).

export type CommunityPlatform = "instagram" | "tiktok" | "reddit" | "x";
export type TermKind = "hashtag" | "search" | "subreddit";
/** Which posts a Find posts asks for (per term, 10 Dec): the newest, or the top of the last week. */
export type TermSort = "newest" | "top";
export type WatchTerm = {
  id: string;
  platform: CommunityPlatform;
  kind: TermKind;
  term: string;
  /** Missing = newest (terms saved before 10 Dec). */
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

/**
 * Which sorts each platform's source can do (10 Dec). Instagram's hashtag page has no sort: newest only.
 * TikTok: date-posted / most-liked · Reddit: new / top (week; a phrase: relevance / top) · X: Latest / Top.
 */
export const SORTS: Record<CommunityPlatform, readonly TermSort[]> = {
  instagram: ["newest"],
  tiktok: ["newest", "top"],
  reddit: ["newest", "top"],
  x: ["newest", "top"],
};

/** The sort a term is fetched with: its own when the platform can do it, else newest. */
export const sortOf = (t: { platform: CommunityPlatform; sort?: TermSort | null }): TermSort =>
  t.sort && SORTS[t.platform].includes(t.sort) ? t.sort : "newest";

/** '#glp1' · 'r/Semaglutide' · '"compounded semaglutide"' (chips, "Found via", found_via). */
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
    if (platform === "reddit")
      return { ok: false, error: "Reddit uses communities (r/…) or phrases, not hashtags." };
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

// ───────────────────────────────────────────── Find posts (Slice 19c)
// One Find posts = one run; one task per term (all X terms share one search, split only if the query would
// be too long), each task ONE page call. Posts older than WINDOW_DAYS are dropped here, so a person only sees
// what's still worth joining.

export const WINDOW_DAYS = 7;
/** X search queries stay under this (X refuses very long queries; 21b's example is ~110). */
export const X_QUERY_MAX = 480;

export type TaskTerm = { id: string; kind: TermKind; term: string; sort?: TermSort };
export type PlannedTask = { platform: CommunityPlatform; terms: TaskTerm[] };

/** The X search for some terms: #tag or "exact phrase", English, no replies or reposts, at least 5 likes. */
export function xSearchQuery(terms: readonly Omit<TaskTerm, "id">[], sinceMs: number): string {
  const parts = terms.map((t) => (t.kind === "hashtag" ? `#${t.term}` : `"${t.term}"`));
  const who = parts.length === 1 ? parts[0] : `(${parts.join(" OR ")})`;
  const since = new Date(sinceMs).toISOString().slice(0, 10);
  return `${who} since:${since} -filter:replies -filter:retweets lang:en min_faves:5`;
}

/**
 * One task per Instagram / TikTok / Reddit term; X terms grouped into as few searches as fit, one group per
 * sort (a search is either Latest or Top). Each task term carries its sort (newest unless Top was picked).
 */
export function planTasks(terms: readonly WatchTerm[], nowMs = Date.now()): PlannedTask[] {
  const tasks: PlannedTask[] = [];
  const x: TaskTerm[][] = [];
  const since = nowMs - WINDOW_DAYS * 86_400_000;
  for (const t of terms) {
    const term: TaskTerm = { id: t.id, kind: t.kind, term: t.term, sort: sortOf(t) };
    if (t.platform !== "x") {
      tasks.push({ platform: t.platform, terms: [term] });
      continue;
    }
    const last = x.findLast((g) => g[0].sort === term.sort);
    if (last && xSearchQuery([...last, term], since).length <= X_QUERY_MAX) last.push(term);
    else x.push([term]);
  }
  return [...tasks, ...x.map((group) => ({ platform: "x" as const, terms: group }))];
}

/** Most a run can spend: one page per task. */
export const runBudget = (tasks: readonly PlannedTask[]) =>
  tasks.reduce((sum, t) => sum + PAGE_COST[t.platform], 0);

/** Only the terms on the platforms picked for this Find posts (none picked = every platform). */
export function onPlatforms<T extends { platform: CommunityPlatform }>(
  terms: readonly T[],
  platforms: readonly CommunityPlatform[] | null,
): T[] {
  return platforms?.length ? terms.filter((t) => platforms.includes(t.platform)) : [...terms];
}

/** Platforms a request asked for: known names only, each once; anything else → null (= all). */
export function parsePlatforms(v: unknown): CommunityPlatform[] | null {
  if (!Array.isArray(v)) return null;
  const out = COMMUNITY_PLATFORMS.filter((p) => v.includes(p));
  return out.length ? out : null;
}

export type PlatformCost = { platform: CommunityPlatform; terms: number; credits: number };

/** The Find posts dialog's rows (21a, like Refresh): terms and the most each platform can cost. */
export function platformBreakdown(terms: readonly WatchTerm[], nowMs = Date.now()): PlatformCost[] {
  return COMMUNITY_PLATFORMS.flatMap((platform) => {
    const mine = terms.filter((t) => t.platform === platform);
    if (mine.length === 0) return [];
    return [{ platform, terms: mine.length, credits: runBudget(planTasks(mine, nowMs)) }];
  });
}

/** Firecrawl Alexandria request for one task's page (INTEGRATIONS.md › Community spike). */
export function communityRequest(task: PlannedTask, nowMs = Date.now()) {
  const t = task.terms[0];
  const top = t.sort === "top";
  if (task.platform === "instagram")
    return {
      provider: "scrapecreators",
      capability: "instagram/hashtag-posts",
      options: { hashtag: t.term, date_posted: "last-week" },
    };
  if (task.platform === "tiktok")
    return {
      provider: "scrapecreators",
      capability: "tiktok/search-videos",
      options: {
        query: t.kind === "hashtag" ? `#${t.term}` : t.term,
        date_posted: "this-week",
        // Not always honoured by TikTok: the feed sorts again anyway.
        sort_by: top ? "most-liked" : "date-posted",
        trim: true,
      },
    };
  if (task.platform === "reddit")
    return t.kind === "subreddit"
      ? {
          provider: "scrapecreators",
          capability: "reddit/subreddit-posts",
          options: top
            ? { subreddit: t.term, sort: "top", timeframe: "week", trim: true }
            : { subreddit: t.term, sort: "new", trim: true },
        }
      : {
          provider: "scrapecreators",
          capability: "reddit/search-posts",
          // "new" search finds unrelated posts (provider note): Newest = relevance within the week.
          options: {
            query: t.term,
            sort: top ? "top" : "relevance",
            timeframe: "week",
            trim: true,
          },
        };
  return {
    provider: "anyapi",
    capability: "twitter/search",
    options: {
      query: xSearchQuery(task.terms, nowMs - WINDOW_DAYS * 86_400_000),
      queryType: top ? "Top" : "Latest",
    },
  };
}

/**
 * A second try when a page comes back completely empty and uncharged (19 fix, 9 Dec: a busy subreddit gave
 * "No new posts"). Reddit: another sort, so it isn't the same cached answer; other platforms: the same page.
 */
export function retryRequest(task: PlannedTask, nowMs = Date.now()) {
  const first = communityRequest(task, nowMs);
  if (task.platform !== "reddit") return first;
  const t = task.terms[0];
  // Another sort than the first try: a subreddit → hot; a phrase → new (Newest) or relevance (Top).
  return t.kind === "subreddit"
    ? { ...first, options: { subreddit: t.term, sort: "hot", trim: true } }
    : {
        ...first,
        options: {
          query: t.term,
          sort: t.sort === "top" ? "relevance" : "new",
          timeframe: "week",
          trim: true,
        },
      };
}

export type FoundPost = {
  external_id: string;
  url: string;
  author: string;
  author_name: string;
  community: string | null;
  title: string;
  body: string;
  likes: number | null;
  comments: number | null;
  posted_at: string | null;
  /** Expiring CDN link to copy into post-thumbs (Instagram / TikTok / X photos). */
  thumb_source: string | null;
};

export type CommunityPage =
  | {
      kind: "ok";
      posts: FoundPost[];
      dropped: number;
      /** Everything the page listed, before our filters (0 = the source sent nothing at all). */
      listed: number;
      creditsCost: number;
    }
  | { kind: "error"; code: string; message: string; creditsCost: number };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const cut = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const fromSeconds = (v: unknown): string | null =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? new Date(v * 1000).toISOString() : null;
const fromIso = (v: unknown): string | null => {
  if (typeof v === "number") return fromSeconds(v);
  if (typeof v !== "string") return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};
const https = (v: unknown): string | null => {
  const s = str(v);
  return s && /^https:\/\//.test(s) && s.length <= 500 ? s : null;
};

/** First WebP / JPEG link in a TikTok url_list (HEIC first in the list isn't accepted by browsers). */
function browserImage(list: unknown): string | null {
  if (!Array.isArray(list)) return null;
  const urls = list.map(str).filter((u): u is string => !!u);
  const ext = (u: string) => {
    try {
      return new URL(u).pathname.toLowerCase().match(/\.(\w+)$/)?.[1] ?? "";
    } catch {
      return "";
    }
  };
  return (
    urls.find((u) => ext(u) === "webp") ??
    urls.find((u) => ext(u) === "jpeg" || ext(u) === "jpg") ??
    null
  );
}

const post = (
  p: Omit<FoundPost, "author" | "author_name" | "title" | "body"> & Obj,
): FoundPost => ({
  external_id: p.external_id.slice(0, 100),
  url: p.url,
  author: cut(p.author, 100),
  author_name: cut(p.author_name, 100),
  community: p.community ? p.community.slice(0, 50) : null,
  title: cut(p.title, 300),
  body: cut(p.body, 2000),
  likes: p.likes,
  comments: p.comments,
  posted_at: p.posted_at,
  thumb_source: p.thumb_source,
});

function mapInstagram(it: Obj): FoundPost | null {
  const id = str(it.id) ?? str(it.shortcode);
  if (!id || it.is_ad === true || it.is_paid_partnership === true) return null;
  const owner = obj(it.owner);
  const url =
    https(it.url) ?? (str(it.shortcode) ? `https://www.instagram.com/p/${it.shortcode}/` : null);
  if (!url) return null;
  return post({
    external_id: id,
    url,
    author: owner.username,
    author_name: owner.full_name,
    community: null,
    title: "",
    body: it.caption,
    likes: num(it.like_count),
    comments: num(it.comment_count),
    posted_at: fromIso(it.taken_at),
    thumb_source: https(it.thumbnail_src) ?? https(it.display_url),
  });
}

function mapTikTok(it: Obj): FoundPost | null {
  const id = str(it.aweme_id);
  if (!id || it.is_ad === true || it.is_paid_partnership === true) return null;
  const author = obj(it.author);
  const handle = str(author.unique_id);
  const url = https(it.url) ?? (handle ? `https://www.tiktok.com/@${handle}/video/${id}` : null);
  if (!url) return null;
  const stats = obj(it.statistics);
  const video = obj(it.video);
  return post({
    external_id: id,
    url,
    author: handle,
    author_name: author.nickname,
    community: null,
    title: "",
    body: it.desc,
    likes: num(stats.digg_count),
    comments: num(stats.comment_count),
    posted_at: fromSeconds(it.create_time) ?? fromIso(it.create_time_utc),
    thumb_source:
      browserImage(obj(video.cover).url_list) ?? browserImage(obj(video.origin_cover).url_list),
  });
}

function mapReddit(it: Obj): FoundPost | null {
  const id = str(it.id);
  const sub = str(it.subreddit);
  if (!id || !sub) return null;
  // A link post's `url` is the outside link: the comments page is where the team joins in.
  const own = https(it.url);
  const permalink = str(it.permalink);
  const url =
    own && /^https:\/\/(www\.|old\.)?reddit\.com\/r\/[^/]+\/comments\//.test(own)
      ? own
      : permalink?.startsWith("/r/")
        ? `https://www.reddit.com${permalink}`
        : `https://www.reddit.com/r/${sub}/comments/${id}/`;
  return post({
    external_id: id,
    url,
    author: it.author,
    author_name: "",
    community: sub,
    title: it.title,
    body: it.selftext,
    likes: num(it.ups) ?? num(it.score),
    comments: num(it.num_comments),
    posted_at: fromSeconds(it.created_utc),
    thumb_source: null,
  });
}

/** Accounts the team won't join on X: markets and news (spike: half the GLP-1 search was stock talk). */
const X_NEWS_FINANCE =
  /news|stock|invest|equit|market|trad(e|er|ing)|financ|capital|crypto|forex|wire|reporter|journal|headline|breaking/i;
const X_ADULT = /18\+|nsfw|onlyfans/i;
export const X_BIG_OUTLET = 1_000_000;

/** Why an X post is left out (null = keep): replies, reposts, cashtags, news / finance, big outlets, adult. */
export function xNoise(it: unknown): string | null {
  const o = obj(it);
  const text = typeof o.text === "string" ? o.text : "";
  const who = `${str(o.authorUsername) ?? ""} ${str(o.authorName) ?? ""}`;
  if (o.isReply === true || /^RT @/.test(text)) return "reply";
  if (/(^|\s)\$[A-Za-z]{1,6}\b/.test(text)) return "cashtag";
  if (/^\W{0,4}(breaking|news)\b/i.test(text) || /^🚨/u.test(text)) return "news";
  if (X_NEWS_FINANCE.test(who)) return "news";
  if ((num(o.authorFollowers) ?? 0) >= X_BIG_OUTLET) return "outlet";
  if (X_ADULT.test(who)) return "adult";
  return null;
}

function mapX(it: Obj): FoundPost | null {
  const id = str(it.id);
  const handle = str(it.authorUsername);
  if (!id || !handle) return null;
  const media = Array.isArray(it.media) ? it.media.map(obj) : [];
  return post({
    external_id: id,
    url: `https://x.com/${handle}/status/${id}`,
    author: handle,
    author_name: it.authorName,
    community: null,
    title: "",
    body: it.text,
    likes: num(it.likeCount),
    comments: num(it.replyCount),
    posted_at: fromSeconds(it.createdUtc) ?? fromIso(it.createdAt),
    thumb_source: https(media.find((m) => m.type === "photo")?.url) ?? null,
  });
}

/**
 * Firecrawl /v2/scrape (alexandria) → the posts of one Find posts page, newest-week only, no duplicates.
 * Errors arrive as HTTP 200 inside data.alexandria[0].error (a missing subreddit: not_found, 0 credits).
 * `dropped` counts what the filters left out (ads, X noise, older than the window).
 */
export function parseCommunityPage(
  platform: CommunityPlatform,
  body: unknown,
  nowMs = Date.now(),
): CommunityPage {
  const data = obj(obj(body).data);
  const item = Array.isArray(data.alexandria) ? obj(data.alexandria[0]) : null;
  const creditsCost = num(item?.creditsCost) ?? num(data.creditsCost) ?? 0;
  if (!item)
    return { kind: "error", code: "bad_response", message: "No result in response", creditsCost };
  if (item.error) {
    const e = obj(item.error);
    return {
      kind: "error",
      code: str(e.code) ?? "provider_error",
      message: str(e.message) ?? "Provider error",
      creditsCost,
    };
  }
  const page = obj(item.data);
  let list: unknown[];
  let map: (it: Obj) => FoundPost | null;
  if (platform === "instagram") {
    list = Array.isArray(page.posts) ? page.posts : [];
    map = mapInstagram;
  } else if (platform === "tiktok") {
    list = Array.isArray(page.search_item_list) ? page.search_item_list : [];
    map = mapTikTok;
  } else if (platform === "reddit") {
    list = Array.isArray(page.posts) ? page.posts : [];
    map = mapReddit;
  } else {
    const out = obj(obj(page.output).data);
    list = (Array.isArray(out.items) ? out.items : []).filter((it) => xNoise(it) === null);
    map = mapX;
  }
  const cutoff = nowMs - WINDOW_DAYS * 86_400_000;
  const seen = new Set<string>();
  const posts: FoundPost[] = [];
  for (const raw of list) {
    const p = map(obj(raw));
    if (!p || seen.has(p.external_id)) continue;
    if (!p.posted_at || Date.parse(p.posted_at) < cutoff) continue;
    seen.add(p.external_id);
    posts.push(p);
  }
  const total =
    platform === "x"
      ? (() => {
          const out = obj(obj(page.output).data);
          return Array.isArray(out.items) ? out.items.length : 0;
        })()
      : list.length;
  return { kind: "ok", posts, dropped: total - posts.length, listed: total, creditsCost };
}

/**
 * Why a page that worked found nothing (kept on the task as `error`, shown in the toast, never a failure):
 * "empty" = the source sent no posts at all; "none_recent" = it did, but none from the last 7 days (or
 * all were ads / noise). Null when it found posts.
 */
export function pageNote(page: { posts: readonly unknown[]; listed: number }): string | null {
  if (page.posts.length > 0) return null;
  return page.listed === 0 ? "empty" : "none_recent";
}

export const NOTE_CODES = ["empty", "none_recent"] as const;

/**
 * Which of a task's terms found a post (labels for found_via). One-term tasks: that term. An X search for
 * several terms: the ones its text mentions (#tag, or the phrase), else all of them.
 */
export function foundVia(terms: readonly Omit<TaskTerm, "id">[], p: FoundPost): string[] {
  if (terms.length === 1) return [termLabel(terms[0])];
  const text = `${p.title} ${p.body}`.toLowerCase().replace(/\s+/g, " ");
  const hit = terms.filter((t) => {
    const term = t.term.toLowerCase();
    if (t.kind === "hashtag")
      return new RegExp(`#${escape(term)}(?![\\p{L}\\p{N}_])`, "u").test(text);
    return text.includes(term) || text.includes(`#${term.replace(/\s+/g, "")}`);
  });
  return (hit.length ? hit : terms).map(termLabel);
}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** found_via after finding a post again: old labels first, new ones added once (case ignored). */
export function mergeFoundVia(old: readonly string[] | null, add: readonly string[]): string[] {
  const out = [...(old ?? [])];
  for (const l of add) if (!out.some((o) => o.toLowerCase() === l.toLowerCase())) out.push(l);
  return out.slice(0, 20);
}

/** Storage path of a community thumbnail (post-thumbs bucket; deleted with the post by cleanup). */
export function communityThumbPath(clientId: string, postId: string, contentType: string) {
  return `${clientId}/community/${postId}.${contentType.includes("webp") ? "webp" : "jpg"}`;
}

/** A finished run: done (every task done), failed (none), partial (some failed). */
export function runStatus(statuses: readonly string[]): "done" | "partial" | "failed" {
  const failed = statuses.filter((s) => s === "failed").length;
  if (failed === 0) return "done";
  return failed === statuses.length ? "failed" : "partial";
}
