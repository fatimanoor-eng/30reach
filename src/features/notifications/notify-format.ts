// Notifications (N1, Figma 20a / M24): what a row says, when, which group it's in and where it goes.
// Pure; tested in notify-format.test.ts.
import { differenceInCalendarDays, differenceInMinutes, isSameDay } from "date-fns";
import { clientPath } from "../../lib/client-path";

export type NotificationType =
  "mention" | "comment" | "reply" | "card_sent" | "pull_finished" | "credits_low";

export type NotificationRow = {
  id: string;
  type: NotificationType;
  actor_id: string | null;
  client_id: string | null;
  card_id: string | null;
  idea_id: string | null;
  comment_id: string | null;
  title: string | null;
  detail: string | null;
  /** Review flow (3 Dec): the person's own words, the requester's or the reviewer's. Missing before the migration. */
  note?: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
  actor: { full_name: string | null; email: string } | null;
};

/** A piece of a row's sentence; `strong` = bold (names, what it's about), `muted` = the extra detail. */
export type Part = { text: string; tone?: "strong" | "muted" };

/** "Ryan Lee" → "Ryan"; no name → the start of the email; a deleted person → "Someone". */
export function actorName(actor: NotificationRow["actor"]): string {
  const first = actor?.full_name?.trim().split(/\s+/)[0];
  if (first) return first;
  const local = actor?.email?.split("@")[0];
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : "Someone";
}

/** Blip's own notices (pull finished, credits low) have no person behind them. */
export const isFromBlip = (n: Pick<NotificationRow, "type" | "actor_id">) =>
  n.type === "pull_finished" || n.type === "credits_low" || !n.actor_id;

/** The row's sentence (20a): "Ryan mentioned you on Holiday eating, no guilt". */
export function rowParts(n: NotificationRow): Part[] {
  const who: Part = { text: actorName(n.actor), tone: "strong" };
  const what: Part = {
    text: n.title?.trim() || (n.idea_id ? "an idea" : "a card"),
    tone: "strong",
  };
  switch (n.type) {
    case "mention":
      return [who, { text: " mentioned you on " }, what];
    case "comment":
      return [
        who,
        {
          text: n.idea_id
            ? " commented on your idea "
            : studio(n)
              ? " commented on the Studio post "
              : " commented on ",
        },
        what,
      ];
    case "reply":
      return [who, { text: " replied to your comment on " }, what];
    case "card_sent":
      // Review flow (3 Dec): an answer to your request (approved / changes), on a Studio post.
      if (n.detail === "approved") return [who, { text: " approved " }, what];
      if (n.detail === "changes") return [who, { text: " asked for changes on " }, what];
      // 4 Dec: the author deleted a post you were reviewing; the review is cancelled.
      if (n.detail === "withdrawn")
        return [who, { text: " deleted the Studio post " }, what, { text: " (review cancelled)" }];
      // detail = what they were asked (send_card): "approve" or "look".
      // Studio S4: a post (link /studio/…) says so; a card reads as before.
      return [
        who,
        { text: n.link?.startsWith("/studio/") ? " sent you the Studio post " : " sent you " },
        what,
        { text: n.detail === "approve" ? " to approve" : " to check" },
      ];
    default: {
      const parts: Part[] = [{ text: n.title?.trim() || "From Blip", tone: "strong" }];
      if (n.detail?.trim()) parts.push({ text: `: ${n.detail.trim()}`, tone: "muted" });
      return parts;
    }
  }
}

const studio = (n: Pick<NotificationRow, "link">) => !!n.link?.startsWith("/studio/");

/** Review flow (3 Dec): the note under the sentence, in quotes ("“Darker cover, please.”"); none = null. */
export function noteLine(n: Pick<NotificationRow, "type" | "note">): string | null {
  const t = n.note?.replace(/\s+/g, " ").trim();
  return n.type === "card_sent" && t ? `“${t}”` : null;
}

/** The plain sentence (screen readers, tests). */
export const rowText = (n: NotificationRow) =>
  rowParts(n)
    .map((p) => p.text)
    .join("") + (noteLine(n) ? ` ${noteLine(n)}` : "");

/** "12 MIN", "4 H", "YESTERDAY", "2 DAYS AGO", "14 NOV" (mono, uppercase in the UI). */
export function timeLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const mins = Math.max(0, differenceInMinutes(now, d));
  if (mins < 1) return "Now";
  if (isSameDay(d, now)) return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h`;
  const days = differenceInCalendarDays(now, d);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** TODAY / EARLIER (20a). Keeps the order it's given (newest first). */
export function groupByDay<T extends { created_at: string }>(rows: T[], now: Date = new Date()) {
  const today: T[] = [];
  const earlier: T[] = [];
  for (const r of rows) (isSameDay(new Date(r.created_at), now) ? today : earlier).push(r);
  return [
    { label: "Today", rows: today },
    { label: "Earlier", rows: earlier },
  ].filter((g) => g.rows.length > 0);
}

/**
 * Where a row goes: its link inside its own client (switching client if needed). A team-wide notice
 * (credits low, no client) opens in the client you're on. Only paths inside the app are followed.
 */
export function targetOf(
  n: Pick<NotificationRow, "client_id" | "link">,
  slugOfClient: (id: string) => string | undefined,
  currentSlug: string | undefined,
): string | null {
  const link = n.link?.trim();
  const page = link && link.startsWith("/") && !link.startsWith("//") ? link : "/overview";
  const slug = (n.client_id && slugOfClient(n.client_id)) || currentSlug;
  return slug ? clientPath(slug, page) : null;
}

export const isMention = (n: Pick<NotificationRow, "type">) => n.type === "mention";
