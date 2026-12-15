// Community feed (Slice 19d, Figma 21a / M21): pure rules for the term chips, the New / Commented / Skipped
// tabs, Newest / Top, the post card's words and the "This week" tally. Tested in community-feed.test.ts.
import type { MoreMenuItem } from "../../components/MoreMenu";
import type { CommentDraft } from "../../lib/ai/ai-api";
import { formatClock, formatShortDate, plural } from "../../lib/format";
import {
  COMMUNITY_PLATFORM_NAME,
  COMMUNITY_PLATFORMS,
  type CommunityPlatform,
  termLabel,
  type WatchTerm,
} from "./community-rules";

export type CommunityStatus = "new" | "commented" | "skipped";
export type FeedSort = "newest" | "top";

export type CommunityPost = {
  id: string;
  platform: CommunityPlatform;
  url: string;
  author: string;
  author_name: string;
  /** The subreddit (Reddit only). */
  community: string | null;
  title: string;
  body: string;
  likes: number | null;
  comments: number | null;
  posted_at: string | null;
  thumb_path: string | null;
  /** Labels of the terms that found it: '#tag', 'r/sub', '"a phrase"'. */
  found_via: string[];
  first_found_at: string;
  status: CommunityStatus;
  status_by: string | null;
  status_at: string | null;
  /** Blip's latest draft (19e), saved by draft-comment. */
  draft: CommentDraft | null;
  /** The comment that was copied when it was marked (Mark as commented). */
  comment_text: string | null;
  /** Week report (25a): the link to the team's reply, optional. */
  reply_url: string | null;
  /** Week report (25a): starred to use in the week's highlights. */
  highlight: boolean;
  /** Week report (25d): what happened after the reply, and a pasted screenshot (community-shots). */
  outcome: string | null;
  shot_path: string | null;
};

export type CommunityRun = {
  status: "running" | "done" | "partial" | "failed";
  found: number;
  credits_used: number;
  finished_at: string | null;
};

/** The chip filter: every post, or one watch term. */
export type TermFilter = "all" | string; // a watch term id

const sameLabel = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Did this term find the post? (found_via holds its label; the platform must match too.) */
export function foundBy(post: CommunityPost, term: Omit<WatchTerm, "id">): boolean {
  const label = termLabel(term);
  return post.platform === term.platform && post.found_via.some((l) => sameLabel(l, label));
}

/** Chip counts (21a "All 24 · #tag 9 …"): every status, so the numbers don't jump when the tab changes. */
export function termCounts(
  posts: readonly CommunityPost[],
  terms: readonly WatchTerm[],
): { all: number; byTerm: Map<string, number> } {
  const byTerm = new Map(terms.map((t) => [t.id, posts.filter((p) => foundBy(p, t)).length]));
  return { all: posts.length, byTerm };
}

export function filterByTerm(
  posts: readonly CommunityPost[],
  terms: readonly WatchTerm[],
  filter: TermFilter,
): CommunityPost[] {
  if (filter === "all") return [...posts];
  const term = terms.find((t) => t.id === filter);
  return term ? posts.filter((p) => foundBy(p, term)) : [...posts];
}

/** "all" or one platform (the feed's platform filter, 9 Dec). */
export type PlatformChoice = "all" | CommunityPlatform;

export function filterByPlatform(
  posts: readonly CommunityPost[],
  platform: PlatformChoice,
): CommunityPost[] {
  return platform === "all" ? [...posts] : posts.filter((p) => p.platform === platform);
}

/**
 * The platform filter's options (9 Dec): All, then every platform that's watched or has posts, in the
 * usual order, each with its count of posts in the open status tab.
 */
export function platformOptions(
  posts: readonly CommunityPost[],
  terms: readonly { platform: CommunityPlatform }[],
  status: CommunityStatus,
): { value: PlatformChoice; count: number }[] {
  const inTab = posts.filter((p) => p.status === status);
  const shown = COMMUNITY_PLATFORMS.filter(
    (pl) => terms.some((t) => t.platform === pl) || posts.some((p) => p.platform === pl),
  );
  return [
    { value: "all", count: inTab.length },
    ...shown.map((pl) => ({ value: pl, count: inTab.filter((p) => p.platform === pl).length })),
  ];
}

/** Tab counts ("New 18 · Commented 4 · Skipped 2") within the chip filter. */
export function statusCounts(posts: readonly CommunityPost[]): Record<CommunityStatus, number> {
  const counts = { new: 0, commented: 0, skipped: 0 };
  for (const p of posts) counts[p.status] += 1;
  return counts;
}

const when = (p: CommunityPost) => Date.parse(p.posted_at ?? p.first_found_at) || 0;
const reach = (p: CommunityPost) => (p.likes ?? 0) + (p.comments ?? 0);

/** Newest = posted most recently; Top = most likes + comments (newest first on a tie). */
export function sortPosts(posts: readonly CommunityPost[], sort: FeedSort): CommunityPost[] {
  return [...posts].sort((a, b) =>
    sort === "top" ? reach(b) - reach(a) || when(b) - when(a) : when(b) - when(a),
  );
}

// ───────────────────────────────────────────── words

/** "12 min" · "2 h" · "1 d" (21a) · then "28 Nov". */
export function postAge(iso: string | null, now: Date = new Date()): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const mins = Math.max(0, Math.floor((now.getTime() - t) / 60_000));
  if (mins < 60) return `${Math.max(1, mins)} min`;
  if (mins < 24 * 60) return `${Math.floor(mins / 60)} h`;
  if (mins < 7 * 24 * 60) return `${Math.floor(mins / (24 * 60))} d`;
  return formatShortDate(iso, now) ?? "";
}

const handle = (p: CommunityPost) => p.author || p.author_name;

/** Card header: "@miss_texas_teen" · "r/Pageants · u/sashandcrown". */
export function authorLine(p: CommunityPost): string {
  if (p.platform === "reddit") {
    const user = handle(p) ? `u/${handle(p)}` : "";
    return [p.community ? `r/${p.community}` : "", user].filter(Boolean).join(" · ") || "Reddit";
  }
  return handle(p) ? `@${handle(p)}` : COMMUNITY_PLATFORM_NAME[p.platform];
}

/** Panel header: "u/sashandcrown in r/Pageants" · "@miss_texas_teen on Instagram". */
export function panelTitle(p: CommunityPost): string {
  if (p.platform === "reddit") {
    const user = handle(p) ? `u/${handle(p)}` : "A post";
    return p.community ? `${user} in r/${p.community}` : user;
  }
  return `${handle(p) ? `@${handle(p)}` : "A post"} on ${COMMUNITY_PLATFORM_NAME[p.platform]}`;
}

/** What the card says: the Reddit title, else the caption. */
export function postText(p: CommunityPost): string {
  return (p.title || p.body).trim();
}

/** "Found via #pageantdress" · "Found via #a, r/b". */
export function foundViaLine(labels: readonly string[]): string {
  return labels.length ? `Found via ${labels.join(", ")}` : "";
}

/** Next to Find posts (10 Dec; was the 21a footer): "Last found 8 Dec, 14:20 · 8 credits". */
export function lastRunLine(run: CommunityRun | null, now: Date = new Date()): string {
  if (!run?.finished_at) return "";
  const at = `${formatShortDate(run.finished_at, now)}, ${formatClock(run.finished_at)}`;
  return `Last found ${at} · ${plural(run.credits_used, "credit")}`;
}

// ───────────────────────────────────────────── this week

/** Monday 00:00 local time of the week `now` is in (the tally "resets Monday"). */
export function weekStart(now: Date = new Date()): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

export type TallyPerson = { id: string | null; comments: number; skipped: number };
export type WeekTally = { comments: number; skipped: number; people: TallyPerson[] };

/**
 * "This week" (21a): comments and skips per person since Monday, from who marked each post (status_by /
 * status_at). Most comments first. A person whose account was removed counts under id null.
 */
export function weekTally(posts: readonly CommunityPost[], now: Date = new Date()): WeekTally {
  const from = weekStart(now).getTime();
  const people = new Map<string | null, TallyPerson>();
  let comments = 0;
  let skipped = 0;
  for (const p of posts) {
    if (p.status === "new" || !p.status_at || Date.parse(p.status_at) < from) continue;
    const row = people.get(p.status_by) ?? { id: p.status_by, comments: 0, skipped: 0 };
    if (p.status === "commented") {
      row.comments += 1;
      comments += 1;
    } else {
      row.skipped += 1;
      skipped += 1;
    }
    people.set(p.status_by, row);
  }
  const list = [...people.values()].sort(
    (a, b) => b.comments - a.comments || b.skipped - a.skipped,
  );
  return { comments, skipped, people: list };
}

/** The panel's empty text for a tab with nothing in it. */
export const EMPTY_TAB: Record<CommunityStatus, { title: string; text: string }> = {
  new: {
    title: "All caught up",
    text: "No new posts here. Press Find posts later, or add more terms to the watchlist.",
  },
  commented: { title: "No comments yet", text: "Posts you mark as commented show here." },
  skipped: { title: "Nothing skipped", text: "Posts you skip show here for 14 days." },
};

/** The ⋯ menu: the same actions as the panel, for a quick change without opening the post. */
export function statusMenu(
  status: CommunityStatus,
  set: (s: CommunityStatus) => void,
): MoreMenuItem[] {
  const items: MoreMenuItem[] = [];
  if (status !== "commented")
    items.push({ label: "Mark as commented", onSelect: () => set("commented") });
  if (status === "new") items.push({ label: "Skip", onSelect: () => set("skipped") });
  if (status !== "new") items.push({ label: "Move back to New", onSelect: () => set("new") });
  return items;
}

/** Under Blip's draft (21a): every platform, plus Reddit's own rule. */
export function commentNote(platform: CommunityPlatform): string {
  return platform === "reddit"
    ? "Helpful first, no hard sell. Reddit removes comments that read like ads."
    : "Helpful first, no hard sell.";
}
