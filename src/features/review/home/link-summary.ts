// Review v2, Round A (Figma 24a / 24b, 14 Dec 2026): what the links list and a link's page say about each link.
// Pure functions, no I/O, so they can be tested.
//
// Counted posts: the ones the client can see (status "in_review" and sent, Round C). A post saved as a draft inside a
// link shows on the link's page with a "Draft" pill but isn't in the progress, nor is one not sent yet.
// "Needs you": a client note I haven't seen, or the client asking for changes since I last opened that post
// (my review_reads.seen_at). Approvals don't need me.
import type { ReviewComment, ReviewLink, ReviewPost } from "../review-api";
import { etDay } from "../review-rules";
import { type ClientStatus, linkState, postTitle } from "../review-share";

export type SummaryPost = Pick<
  ReviewPost,
  | "id"
  | "review_link_id"
  | "status"
  | "sent_at"
  | "client_status"
  | "decided_by_name"
  | "decided_at"
  | "goes_live_at"
  | "title"
  | "caption"
  | "created_at"
>;
export type SummaryComment = Pick<
  ReviewComment,
  "id" | "post_id" | "author_kind" | "author_name" | "body" | "created_at"
>;
export type SummaryLink = Pick<
  ReviewLink,
  | "id"
  | "name"
  | "created_at"
  | "expires_at"
  | "revoked_at"
  | "client_opened_at"
  | "client_opened_name"
>;
/** post id → when I last opened it. */
export type Reads = ReadonlyMap<string, string>;

const after = (iso: string, seen: string | undefined) =>
  !seen || Date.parse(iso) > Date.parse(seen);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Posts in the order they go live (no date last), then oldest first. */
export function byGoLive(
  a: Pick<SummaryPost, "goes_live_at" | "created_at">,
  b: Pick<SummaryPost, "goes_live_at" | "created_at">,
): number {
  if (a.goes_live_at && b.goes_live_at && a.goes_live_at !== b.goes_live_at)
    return a.goes_live_at < b.goes_live_at ? -1 : 1;
  if (!!a.goes_live_at !== !!b.goes_live_at) return a.goes_live_at ? -1 : 1;
  return Date.parse(a.created_at) - Date.parse(b.created_at);
}

/** The link's posts, in the order they go live. */
export function postsOfLink<T extends SummaryPost>(posts: readonly T[], linkId: string): T[] {
  return posts.filter((p) => p.review_link_id === linkId).sort(byGoLive);
}

/** "28 Dec to 3 Jan · 4 posts", "28 Dec · 1 post", or "2 posts" when none has a date (24a / 24b). */
export function datesLine(posts: readonly Pick<SummaryPost, "goes_live_at">[]): string {
  const count = plural(posts.length, "post", "posts");
  const dates = posts
    .map((p) => p.goes_live_at)
    .filter((d): d is string => !!d)
    .sort();
  if (!dates.length) return count;
  const first = etDay(dates[0]);
  const last = etDay(dates[dates.length - 1]);
  return `${first === last ? first : `${first} to ${last}`} · ${count}`;
}

export type Progress = {
  total: number;
  approved: number;
  changes: number;
  waiting: number;
  /** One bar segment per post: approved first, then changes asked, then waiting. */
  segments: ClientStatus[];
  /** "2 of 4 approved", "All approved", or "" with nothing in review. */
  label: string;
};

export function progress(
  posts: readonly Pick<SummaryPost, "status" | "sent_at" | "client_status">[],
): Progress {
  const shown = posts.filter((p) => p.status === "in_review" && p.sent_at);
  const count = (s: ClientStatus) => shown.filter((p) => p.client_status === s).length;
  const approved = count("approved");
  const changes = count("changes");
  const waiting = count("waiting");
  const total = shown.length;
  return {
    total,
    approved,
    changes,
    waiting,
    segments: [
      ...Array<ClientStatus>(approved).fill("approved"),
      ...Array<ClientStatus>(changes).fill("changes"),
      ...Array<ClientStatus>(waiting).fill("waiting"),
    ],
    label: !total ? "" : approved === total ? "All approved" : `${approved} of ${total} approved`,
  };
}

/** "1 change asked", "2 changes asked". */
export const changesChip = (n: number) => plural(n, "change asked", "changes asked");
/** "1 new note", "2 new notes". */
export const notesChip = (n: number) => plural(n, "new note", "new notes");
/** "1 to review", "2 to review". */
export const waitingChip = (n: number) => `${n} to review`;

export type Unseen = {
  /** Client notes I haven't seen, on this link's posts. */
  notes: number;
  /** Posts where the client asked for changes since I last opened them. */
  changes: number;
  /** The newest of those (for the banner), or null. */
  latest: { name: string; at: string } | null;
};

/** What the client did on these posts since I last opened each one. */
export function unseen(
  posts: readonly SummaryPost[],
  comments: readonly SummaryComment[],
  reads: Reads,
): Unseen {
  const ids = new Set(posts.map((p) => p.id));
  let latest: Unseen["latest"] = null;
  const newer = (name: string, at: string) => {
    if (!latest || Date.parse(at) > Date.parse(latest.at)) latest = { name, at };
  };
  let notes = 0;
  for (const c of comments) {
    if (!ids.has(c.post_id) || c.author_kind !== "client") continue;
    if (!after(c.created_at, reads.get(c.post_id))) continue;
    notes++;
    newer(c.author_name, c.created_at);
  }
  let changes = 0;
  for (const p of posts) {
    if (p.status !== "in_review" || p.client_status !== "changes" || !p.decided_at) continue;
    if (!after(p.decided_at, reads.get(p.id))) continue;
    changes++;
    newer(p.decided_by_name ?? "The client", p.decided_at);
  }
  return { notes, changes, latest };
}

export const needsYou = (u: Unseen) => u.notes > 0 || u.changes > 0;

/** Client notes I haven't seen on one post (the card's red count in 24b). */
export function unseenNotesOn(
  postId: string,
  comments: readonly SummaryComment[],
  reads: Reads,
): number {
  return comments.filter(
    (c) =>
      c.post_id === postId && c.author_kind === "client" && after(c.created_at, reads.get(postId)),
  ).length;
}

/** The newest client note on a post (shown on a "Changes asked" card), or null. */
export function newestClientNote(
  postId: string,
  comments: readonly SummaryComment[],
): SummaryComment | null {
  let out: SummaryComment | null = null;
  for (const c of comments)
    if (c.post_id === postId && c.author_kind === "client")
      if (!out || Date.parse(c.created_at) >= Date.parse(out.created_at)) out = c;
  return out;
}

export type LastFromClient =
  | { kind: "acted"; name: string; at: string }
  | { kind: "opened"; name: string | null; at: string }
  | { kind: "never" };

/**
 * "Last from client" (24a): the newest client note or decision on the link, else when they opened it, else
 * never. Seen or not, it doesn't matter here.
 */
export function lastFromClient(
  link: Pick<SummaryLink, "client_opened_at" | "client_opened_name">,
  posts: readonly SummaryPost[],
  comments: readonly SummaryComment[],
): LastFromClient {
  const ids = new Set(posts.map((p) => p.id));
  let best: { name: string; at: string } | null = null;
  const consider = (name: string, at: string) => {
    if (!best || Date.parse(at) > Date.parse(best.at)) best = { name, at };
  };
  for (const c of comments)
    if (ids.has(c.post_id) && c.author_kind === "client") consider(c.author_name, c.created_at);
  for (const p of posts)
    if (p.decided_at && p.decided_by_name) consider(p.decided_by_name, p.decided_at);
  if (best) return { kind: "acted", ...(best as { name: string; at: string }) };
  if (link.client_opened_at)
    return { kind: "opened", name: link.client_opened_name, at: link.client_opened_at };
  return { kind: "never" };
}

/** "now", "2 h ago", "yesterday", "3 d ago", "28 Dec" (24a's "Doug · 2 h ago"). */
export function agoLabel(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 2 * 86400) return "yesterday";
  if (seconds < 7 * 86400) return `${Math.floor(seconds / 86400)} d ago`;
  return etDay(iso);
}

/** The row's words: "Doug · 2 h ago", "Doug · opened 2 h ago", "Opened · 2 h ago", "Not opened yet". */
export function lastFromClientLabel(last: LastFromClient, now = Date.now()): string {
  if (last.kind === "never") return "Not opened yet";
  const when = agoLabel(last.at, now);
  if (last.kind === "acted") return `${last.name} · ${when}`;
  return last.name ? `${last.name} · opened ${when}` : `Opened · ${when}`;
}

/** 24b's dates line ending: "Doug opened it 2 h ago", "The client opened it …", "Not opened yet". */
export function openedLine(
  link: Pick<SummaryLink, "client_opened_at" | "client_opened_name">,
  now = Date.now(),
): string {
  if (!link.client_opened_at) return "Not opened yet";
  return `${link.client_opened_name ?? "The client"} opened it ${agoLabel(link.client_opened_at, now)}`;
}

export const isEnded = (link: Pick<SummaryLink, "expires_at" | "revoked_at">, now = Date.now()) =>
  linkState(link, now) !== "open";

/** The link status pill: "Open until 8 Jan" or "Ended". */
export const statusLabel = (
  link: Pick<SummaryLink, "expires_at" | "revoked_at">,
  now = Date.now(),
) => (isEnded(link, now) ? "Ended" : `Open until ${etDay(link.expires_at)}`);

export type Tab = "all" | "needs" | "ended";

/** One row of the links list, everything worked out. */
export type LinkRow<L extends SummaryLink = SummaryLink, P extends SummaryPost = SummaryPost> = {
  link: L;
  posts: P[];
  progress: Progress;
  unseen: Unseen;
  last: LastFromClient;
  ended: boolean;
};

export function linkRows<L extends SummaryLink, P extends SummaryPost>(
  links: readonly L[],
  posts: readonly P[],
  comments: readonly SummaryComment[],
  reads: Reads,
  now = Date.now(),
): LinkRow<L, P>[] {
  return links.map((link) => {
    const own = postsOfLink(posts, link.id);
    return {
      link,
      posts: own,
      progress: progress(own),
      unseen: unseen(own, comments, reads),
      last: lastFromClient(link, own, comments),
      ended: isEnded(link, now),
    };
  });
}

/** Tabs (24a): All = links still open, Needs you = any link with unseen client activity, Ended. */
export function inTab(row: Pick<LinkRow, "ended" | "unseen">, tab: Tab): boolean {
  if (tab === "ended") return row.ended;
  if (tab === "needs") return needsYou(row.unseen);
  return !row.ended;
}

export function tabCounts(rows: readonly Pick<LinkRow, "ended" | "unseen">[]) {
  return {
    all: rows.filter((r) => inTab(r, "all")).length,
    needs: rows.filter((r) => inTab(r, "needs")).length,
    ended: rows.filter((r) => inTab(r, "ended")).length,
  };
}

/** Search (24a): the link's name, or any of its posts' titles and captions. Case and accents ignored. */
export function matches(
  row: {
    link: Pick<SummaryLink, "name">;
    posts: readonly Pick<SummaryPost, "title" | "caption">[];
  },
  query: string,
): boolean {
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const q = fold(query.trim());
  if (!q) return true;
  return (
    fold(row.link.name).includes(q) ||
    row.posts.some((p) => fold(p.title ?? "").includes(q) || fold(p.caption).includes(q))
  );
}

/** Rows in the list: unseen activity first (newest first), then newest link first. */
export function sortRows<R extends Pick<LinkRow, "unseen" | "link">>(rows: readonly R[]): R[] {
  const key = (r: R) => (r.unseen.latest ? Date.parse(r.unseen.latest.at) : 0);
  return [...rows].sort(
    (a, b) => key(b) - key(a) || Date.parse(b.link.created_at) - Date.parse(a.link.created_at),
  );
}

/**
 * The needs-you banner (24a): the link with the newest unseen client activity, in words.
 * "Doug asked for changes on 1 post and left 2 notes in Week 4", or null when nothing needs me.
 */
export function bannerFor<R extends Pick<LinkRow, "unseen" | "link">>(
  rows: readonly R[],
): { row: R; text: string; at: string } | null {
  const row = sortRows(rows.filter((r) => needsYou(r.unseen)))[0];
  if (!row?.unseen.latest) return null;
  const { name, at } = row.unseen.latest;
  const parts: string[] = [];
  if (row.unseen.changes)
    parts.push(`asked for changes on ${plural(row.unseen.changes, "post", "posts")}`);
  if (row.unseen.notes) parts.push(`left ${plural(row.unseen.notes, "note", "notes")}`);
  return { row, text: `${name} ${parts.join(" and ")} in ${row.link.name}`, at };
}

/** Posts not in any link yet (24a's "2 drafts not in a link yet"). */
export const unlinked = <P extends Pick<SummaryPost, "review_link_id">>(posts: readonly P[]) =>
  posts.filter((p) => !p.review_link_id);

export const draftsLine = (n: number) => `${plural(n, "draft", "drafts")} not in a link yet`;

/** A card's title (24b): the post's own title, else its caption's first line ("No caption yet"). */
export const cardTitle = (p: Pick<SummaryPost, "title" | "caption">) => postTitle(p);
