// Review v2, Round E (15 Dec 2026, Figma 23c–23k): the rules behind the client's review page. Which post is still to
// review and which comes next, the top bar's lines ("Week 4 · 28 Dec to 3 Jan", "Post 1 of 4"), the progress
// segments, the line under a post's title, each phone's label, the all-done summary and the intro's "seen" flag.
import { etDay, goesLiveLabel, REVIEW_PLATFORM_NAME, type ReviewPlatform } from "../review-rules";
import { formatLabel, type FormatId, type PreviewView } from "../review-formats";
import type { ClientStatus } from "../review-share";
import { weekdayDay } from "../review-share";
import { slidesOf } from "../views/shape";
import type { PreviewMedia } from "../identity";
import type { VersionStatus } from "../../../../supabase/functions/_shared/review-versions";

type Version = { platform: ReviewPlatform; status: VersionStatus };
type Post = { id: string; client_status: ClientStatus; versions: readonly Version[] };

/** A post still needs the client: one of its platforms is still "to review" (no versions: its own status). */
export const needsReview = (post: Post) =>
  post.versions.length
    ? post.versions.some((v) => v.status === "to_review")
    : post.client_status === "waiting";

/** Posts with every platform decided. */
export const reviewedCount = (posts: readonly Post[]) =>
  posts.filter((p) => !needsReview(p)).length;

export const allReviewed = (posts: readonly Post[]) =>
  posts.length > 0 && posts.every((p) => !needsReview(p));

/** The first post still to review, or the first post when they're all done. */
export const startPost = (posts: readonly Post[]) =>
  (posts.find(needsReview) ?? posts[0])?.id ?? null;

/** After this post: the next one still to review (after it, then from the top), else null. */
export function nextToReview(posts: readonly Post[], fromId: string): string | null {
  const at = posts.findIndex((p) => p.id === fromId);
  const order = [...posts.slice(at + 1), ...posts.slice(0, Math.max(0, at))];
  return order.find(needsReview)?.id ?? null;
}

/** "28 Dec to 3 Jan", "28 Dec" (one day), or null (no dates): the posts' go-live days, in ET. */
export function datesLine(posts: readonly { goes_live_at: string | null }[]): string | null {
  const dates = posts
    .map((p) => p.goes_live_at)
    .filter((d): d is string => !!d)
    .sort();
  if (!dates.length) return null;
  const first = etDay(dates[0]);
  const last = etDay(dates[dates.length - 1]);
  return first === last ? first : `${first} to ${last}`;
}

/** The top bar's small line: "Week 4 · 28 Dec to 3 Jan" (the link's name, then the dates). */
export function weekLine(linkName: string, posts: readonly { goes_live_at: string | null }[]) {
  const dates = datesLine(posts);
  return dates ? `${linkName} · ${dates}` : linkName;
}

/** A progress segment / rail dot: the post on screen is black, the rest say their status. */
export type Tone = "current" | "approved" | "changes" | "waiting";
export function toneOf(post: Post, current: boolean): Tone {
  if (current) return "current";
  if (post.client_status === "changes") return "changes";
  return needsReview(post) ? "waiting" : "approved";
}

export const TONE_BG: Record<Tone, string> = {
  current: "bg-ink",
  approved: "bg-fresh",
  changes: "bg-spark",
  waiting: "bg-line-dash",
};

/** The status words for a rail dot's tooltip and accessible name. */
export const TONE_WORD: Record<ClientStatus, string> = {
  waiting: "To review",
  approved: "Approved",
  changes: "Changes asked",
};

/** "6 slides" · "4 images" · "3 parts" · "12 pages" · "" (one image, a video, text). */
function countLine(format: FormatId | null, media: PreviewMedia[], parts: number): string {
  if (format === "thread") return parts > 1 ? `${parts} parts` : "";
  if (format === "document") {
    const pages = slidesOf(media).length;
    return media.length ? `${pages} ${pages === 1 ? "page" : "pages"}` : "";
  }
  if (media.length < 2 || media[0]?.type !== "image") return "";
  return format === "carousel" || format === "photo"
    ? `${media.length} slides`
    : `${media.length} images`;
}

/** 23d's line under the title: "Mon 28 Dec · 12 pm ET · Instagram: Carousel · 6 slides". */
export function postMeta(
  post: { goes_live_at: string | null; thread: readonly unknown[] },
  platform: ReviewPlatform,
  format: FormatId | null,
  media: PreviewMedia[],
): string {
  const when = post.goes_live_at
    ? [weekdayDay(post.goes_live_at), goesLiveLabel(post.goes_live_at).split(", ")[1]]
    : [];
  const what = format
    ? `${REVIEW_PLATFORM_NAME[platform]}: ${formatLabel(platform, format)}`
    : REVIEW_PLATFORM_NAME[platform];
  const count = countLine(format, media, post.thread.length + 1);
  return [...when, what, ...(count ? [count] : [])].join(" · ");
}

/** Each phone's heading and the line under it (23c / 23d and the tabs 8015:2 / 604 / 1217). */
export function viewText(
  platform: ReviewPlatform,
  format: FormatId | null,
  view: PreviewView,
): { title: string; sub: string } {
  const thread = format === "thread";
  if (view === "full") return { title: "Full screen", sub: "As it plays" };
  if (format === "story") return { title: "In the feed", sub: "In the stories row" };
  if (view === "feed") {
    if (platform === "tiktok") return { title: "For You", sub: "Full screen, as it plays" };
    if (platform === "x")
      return {
        title: "In the timeline",
        sub: thread ? "First post of the thread" : "Text stops at “Show more”",
      };
    if (platform === "facebook")
      return { title: "In the feed", sub: "Caption stops at “See more”" };
    if (platform === "linkedin") return { title: "In the feed", sub: "Text stops at “…more”" };
    return { title: "In the feed", sub: "Caption stops at “more”" };
  }
  if (view === "profile") {
    if (platform === "facebook") return { title: "On the page", sub: "Pinned under Posts" };
    if (platform === "x") return { title: "On the profile", sub: "Pinned on the profile" };
    if (platform === "linkedin")
      return { title: "On the company page", sub: "Under the Posts tab" };
    return { title: "On the profile", sub: "With the posts already up" };
  }
  if (platform === "x")
    return thread
      ? { title: "Opened thread", sub: "The whole thread" }
      : { title: "Opened", sub: "Full post and replies" };
  if (platform === "linkedin") return { title: "Opened", sub: "Full text and comments" };
  return { title: "Opened", sub: "Full caption and comments" };
}

type DonePost = Post & {
  kind?: "post" | "profile";
  comments: readonly {
    platform?: ReviewPlatform | null;
    parent_id?: string | null;
    current?: boolean;
    author_kind: "team" | "client";
  }[];
};

const names = (platforms: ReviewPlatform[]) => {
  const words = platforms.map((p) => REVIEW_PLATFORM_NAME[p]);
  return words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0];
};

/**
 * 23h's line under each post: "All 4 platforms approved" · "Approved" · "Changes asked on Instagram · 2 notes" ·
 * "2 of 4 to review". Notes: the client's notes this round on the platforms they asked changes on.
 */
export function doneLine(post: DonePost): { text: string; tone: ClientStatus } {
  const versions = post.versions;
  const single = versions.length < 2 || post.kind === "profile";
  const changed = versions.filter((v) => v.status === "changes").map((v) => v.platform);
  if (changed.length || (!versions.length && post.client_status === "changes")) {
    const notes = post.comments.filter(
      (c) =>
        c.author_kind === "client" &&
        !c.parent_id &&
        c.current !== false &&
        (!c.platform || changed.includes(c.platform)),
    ).length;
    const what = single || !changed.length ? "Changes asked" : `Changes asked on ${names(changed)}`;
    return {
      text: notes ? `${what} · ${notes} ${notes === 1 ? "note" : "notes"}` : what,
      tone: "changes",
    };
  }
  const left = versions.filter((v) => v.status === "to_review").length;
  if (left || (!versions.length && post.client_status === "waiting"))
    return {
      text: single ? "To review" : `${left} of ${versions.length} to review`,
      tone: "waiting",
    };
  return {
    text: single ? "Approved" : `All ${versions.length} platforms approved`,
    tone: "approved",
  };
}

/** 23g is shown once per link on this device. The key keeps only the token's start. */
export const introKey = (token: string) => `30reach.review.intro.${token.slice(0, 16)}`;

export function introSeen(token: string): boolean {
  try {
    return window.localStorage.getItem(introKey(token)) === "1";
  } catch {
    return false;
  }
}

export function markIntroSeen(token: string) {
  try {
    window.localStorage.setItem(introKey(token), "1");
  } catch {
    // Private browsing: the intro shows again next time.
  }
}

/** 23g's "4 posts · about 5 min": about a minute and a quarter a post, at least a minute. */
export function introLength(count: number): string {
  const minutes = Math.max(1, Math.round(count * 1.25));
  return `${count} ${count === 1 ? "post" : "posts"} · about ${minutes} min`;
}

/** Polish round (16 Dec 2026): the guided tour shows once per link on this device, after the intro. */
export const tourKey = (token: string) => `30reach.review.tour.${token.slice(0, 16)}`;

export function tourSeen(token: string): boolean {
  try {
    return window.localStorage.getItem(tourKey(token)) === "1";
  } catch {
    return false;
  }
}

export function markTourSeen(token: string) {
  try {
    window.localStorage.setItem(tourKey(token), "1");
  } catch {
    // Private browsing: the tour shows again next time.
  }
}

type Box = { top: number; left: number; width: number; height: number };

/**
 * Where the tour's card goes for a highlighted element: below it when it fits, else above, else over its
 * bottom edge (a tall element), and always inside the screen with a 12 px margin.
 */
export function placeTourCard(
  target: Box,
  card: { width: number; height: number },
  screen: { width: number; height: number },
  gap = 12,
): { top: number; left: number; side: "below" | "above" | "over" } {
  const m = 12;
  const left = Math.min(
    Math.max(m, target.left + target.width / 2 - card.width / 2),
    Math.max(m, screen.width - card.width - m),
  );
  const below = target.top + target.height + gap;
  if (below + card.height <= screen.height - m) return { top: below, left, side: "below" };
  const above = target.top - gap - card.height;
  if (above >= m) return { top: above, left, side: "above" };
  return {
    top: Math.max(
      m,
      Math.min(screen.height - card.height - m, target.top + target.height - card.height - gap),
    ),
    left,
    side: "over",
  };
}
