// Review Part 2 (Figma 22a / 22b / 22c, 11 Dec 2026): the rules for the client's review link and the team's
// side of it: titles, statuses, progress, unread counts, pin numbers, the link's state, short times.
import { itemTitle } from "./profile-rules";
import { etDay, etToIso, isoToEt } from "./review-rules";

export type ClientStatus = "waiting" | "approved" | "changes";

export const TITLE_MAX = 80;

/**
 * The post's title, else its caption's first line cut at ~60 characters. Round B2: a profile setup item without a
 * title is "LinkedIn profile" (profile-rules.ts).
 */
export const postTitle = itemTitle;

export const STATUS_LABEL: Record<ClientStatus, string> = {
  // Round B2 (23d): the client sees the same words as the team ("To review").
  waiting: "To review",
  approved: "Approved",
  changes: "Changes asked",
};

/** Pill colours (DESIGN_SYSTEM status pills). */
export const STATUS_PILL: Record<ClientStatus, string> = {
  waiting: "bg-soft text-muted-strong",
  approved: "bg-status-approved text-fresh",
  changes: "bg-spark-tint text-spark-text",
};

/** "3 of 12 approved", and the bar's share (0–1). */
export function approvedProgress(posts: readonly { client_status: ClientStatus }[]) {
  const done = posts.filter((p) => p.client_status === "approved").length;
  return {
    done,
    total: posts.length,
    label: `${done} of ${posts.length} approved`,
    share: posts.length ? done / posts.length : 0,
  };
}

/** After a decision: the next post still waiting (after this one, then from the top), or null. */
export function nextWaiting<T extends { id: string; client_status: ClientStatus }>(
  posts: readonly T[],
  currentId: string,
): T | null {
  const at = posts.findIndex((p) => p.id === currentId);
  const order = [...posts.slice(at + 1), ...posts.slice(0, Math.max(0, at))];
  return order.find((p) => p.client_status === "waiting") ?? null;
}

/** Client comments since I last opened the post (all of them if I never have). */
export function unreadCount(
  comments: readonly { author_kind: "team" | "client"; created_at: string }[],
  seenAt: string | undefined,
): number {
  return comments.filter(
    (c) => c.author_kind === "client" && (!seenAt || Date.parse(c.created_at) > Date.parse(seenAt)),
  ).length;
}

/**
 * The time to mark a post seen at: now, or the newest comment if its time is later (the server's clock
 * can run ahead of this device's). Marking at "now" alone would leave that comment unread, and the
 * page would mark it again and again.
 */
export function seenStamp(now: number, comments: readonly { created_at: string }[]): string {
  const latest = comments.reduce((m, c) => Math.max(m, Date.parse(c.created_at) || 0), 0);
  return new Date(Math.max(now, latest)).toISOString();
}

/** Pin numbers: 1, 2, 3 … in the order the pinned comments were made. comment id → number. */
export function pinNumbers(
  comments: readonly { id: string; pin_x: number | null; created_at: string }[],
): Map<string, number> {
  const out = new Map<string, number>();
  [...comments]
    .filter((c) => c.pin_x != null)
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
    .forEach((c, i) => out.set(c.id, i + 1));
  return out;
}

export type LinkState = "open" | "revoked" | "expired";

export function linkState(
  link: { expires_at: string; revoked_at: string | null },
  now = Date.now(),
): LinkState {
  if (link.revoked_at) return "revoked";
  return Date.parse(link.expires_at) > now ? "open" : "expired";
}

/** "24 Dec" (ET), for "valid until 24 Dec". */
export const validUntil = (iso: string) => etDay(iso);

/** "Mon 28 Dec" in ET. */
export function weekdayDay(iso: string): string {
  const date = isoToEt(iso).slice(0, 10);
  const [y, m, d] = date.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "short",
    timeZone: "UTC",
  });
  return `${weekday} ${etDay(iso)}`;
}

/** "12 posts · 14 Dec to 10 Jan" (the go-live dates; posts without one don't count). */
export function postsLine(posts: readonly { goes_live_at: string | null }[]): string {
  const count = `${posts.length} ${posts.length === 1 ? "post" : "posts"}`;
  const dates = posts
    .map((p) => p.goes_live_at)
    .filter((d): d is string => !!d)
    .sort();
  if (!dates.length) return count;
  const first = etDay(dates[0]);
  const last = etDay(dates[dates.length - 1]);
  return first === last ? `${count} · ${first}` : `${count} · ${first} to ${last}`;
}

/** "now" · "20 min" · "2 h" · "3 d" · "28 Dec" (comment times, as in 22a). */
export function shortAgo(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (seconds < 60) return "now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h`;
  if (seconds < 7 * 86400) return `${Math.floor(seconds / 86400)} d`;
  return etDay(iso);
}

/** "2026-12-24" (the date input) ⇄ the end of that day in ET as an instant. */
export function expiryFromDate(date: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return etToIso(`${date}T23:59`);
}
export const dateFromExpiry = (iso: string) => isoToEt(iso).slice(0, 10);

/** The name a client typed once (kept in this browser). */
export const NAME_KEY = "30reach.review.name";
export const NAME_MAX = 60;
export const cleanName = (s: string) => s.trim().replace(/\s+/g, " ").slice(0, NAME_MAX);

/** "Fatima · Breakthirty" for the team (first name), the client's name as they typed it. */
export const authorLabel = (c: { author_name: string; author_kind: "team" | "client" }) =>
  c.author_kind === "team" ? `${c.author_name.split(" ")[0]} · Breakthirty` : c.author_name;
