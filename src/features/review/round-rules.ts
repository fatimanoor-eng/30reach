// Review v2, Round C (15 Dec 2026, Figma 24b round pill, 24c notes rail, 24d Send to client): the rules for rounds,
// with no I/O, so they're tested (round-rules.test.ts).
// - Round 1 is internal (the team's notes); each Send to client starts the next round, with the client.
// - A post is "Ready" in the internal round when it's in review and has no unresolved internal note (Fatima, 15 Dec);
//   "Draft" is a saved draft.
// - A post added to a link already with the client is "Not sent yet" until "Send update" (Fatima, 15 Dec).
// - The client never sees internal notes; earlier client rounds stay for them, collapsed and read-only. What the
//   client may see is decided by review-public (clientNotes); the team's rail only says so.
import { format } from "date-fns";
import type { ReviewComment, ReviewLink, ReviewPost, ReviewRound } from "./review-api";
import { REVIEW_PLATFORM_NAME, type ReviewPlatform } from "./review-rules";

export type RoundLike = Pick<ReviewRound, "id" | "number" | "kind">;

/** The link's current round (null: none known, e.g. the data isn't loaded). */
export function currentRound<R extends RoundLike>(
  link: Pick<ReviewLink, "current_round_id"> | null | undefined,
  rounds: readonly R[] | undefined,
): R | null {
  if (!link?.current_round_id) return null;
  return rounds?.find((r) => r.id === link.current_round_id) ?? null;
}

/** "1st", "2nd", "3rd", "4th", "11th", "21st". */
export function ordinal(n: number) {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${{ 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th"}`;
}

/**
 * Polish round (16 Dec 2026): which look the client is on. Round 1 is the team's (internal), so a client round's look
 * is its number minus one: Round 2 = the first look, Round 3 = the 2nd look.
 */
export const lookOf = (round: Pick<RoundLike, "number">) => Math.max(1, round.number - 1);

/**
 * A round in plain words (the round pill, the rail's group headings, the Send dialog): "Internal review",
 * "With Doug" (the first client round), "With Doug · 2nd look", "With Doug · 3rd look".
 */
export function roundName(round: RoundLike, reviewer: string | null) {
  if (round.kind === "internal") return "Internal review";
  const who = `With ${reviewer?.trim() || "the client"}`;
  const look = lookOf(round);
  return look > 1 ? `${who} · ${ordinal(look)} look` : who;
}

/** The client's page, an earlier round: "First look", "2nd look". */
export const lookName = (roundNumber: number) => {
  const look = lookOf({ number: roundNumber });
  return look === 1 ? "First look" : `${ordinal(look)} look`;
};

type Note = Pick<
  ReviewComment,
  | "id"
  | "post_id"
  | "pin_x"
  | "round_id"
  | "parent_id"
  | "resolved_at"
  | "author_name"
  | "author_kind"
  | "created_by"
  | "platform"
  | "hidden_from_client"
>;

/** A note in an internal round, or on a draft in no link: the client never sees it. */
export const isInternal = (note: Pick<Note, "round_id">, rounds: readonly RoundLike[]) => {
  const round = rounds.find((r) => r.id === note.round_id);
  return !round || round.kind === "internal";
};

/** The post's open internal notes (top-level, unresolved): what keeps it from "Ready". */
export const openInternalNotes = <N extends Note>(
  postId: string,
  notes: readonly N[],
  rounds: readonly RoundLike[],
) =>
  notes.filter(
    (n) => n.post_id === postId && !n.parent_id && !n.resolved_at && isInternal(n, rounds),
  );

/** The post's pill while the link is in its internal round: "Ready", or why not. */
export type InternalState = "draft" | "ready" | "open_notes";
export function internalState(
  post: Pick<ReviewPost, "id" | "status">,
  notes: readonly Note[],
  rounds: readonly RoundLike[],
): InternalState {
  if (post.status !== "in_review") return "draft";
  return openInternalNotes(post.id, notes, rounds).length ? "open_notes" : "ready";
}

/** A post in the link that the client hasn't had yet, while the link is with the client. */
export const notSentYet = (post: Pick<ReviewPost, "status" | "sent_at">, round: RoundLike | null) =>
  round?.kind === "client" && post.status === "in_review" && !post.sent_at;

/** "Ryan and you", "you", "Ryan, Sam and you": who wrote these notes (first names). */
export function authorsLine(
  notes: readonly Pick<Note, "author_name" | "created_by">[],
  me: string | null,
) {
  const names: string[] = [];
  let mine = false;
  for (const n of notes) {
    if (me && n.created_by === me) mine = true;
    else {
      // First names, as on the notes ("Ryan and you").
      const first = n.author_name.trim().split(/\s+/)[0] ?? "";
      if (first && !names.includes(first)) names.push(first);
    }
  }
  const all = [...names, ...(mine ? ["you"] : [])];
  if (all.length <= 1) return all[0] ?? "";
  return `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export type SendSummary = {
  /** The posts the client will see now (in review), and how many platform versions they have. */
  posts: number;
  versions: number;
  /** "4 posts, each with its platform versions". */
  postsLine: string;
  /** Internal notes (with replies) that stay hidden, and who wrote them. */
  hidden: number;
  hiddenLine: string | null;
  /** "Link stays open until 8 Jan". */
  untilLine: string;
  /** The posts with an unresolved internal note, in one line (it doesn't block). */
  warning: string | null;
  /** Saved drafts in the link that won't go. */
  drafts: number;
};

/** What the Send to client dialog (24d) lists. */
export function sendSummary<
  P extends Pick<ReviewPost, "id" | "status"> & { versions: readonly unknown[] },
>(input: {
  link: Pick<ReviewLink, "expires_at">;
  posts: readonly P[];
  notes: readonly Note[];
  rounds: readonly RoundLike[];
  me: string | null;
  title: (post: P) => string;
}): SendSummary {
  const going = input.posts.filter((p) => p.status === "in_review");
  const ids = new Set(going.map((p) => p.id));
  const versions = going.reduce((n, p) => n + p.versions.length, 0);
  const internal = input.notes.filter((n) => ids.has(n.post_id) && isInternal(n, input.rounds));
  const flagged = going.filter((p) => openInternalNotes(p.id, input.notes, input.rounds).length);
  const titles = flagged.map((p) => `“${input.title(p)}”`).join(", ");
  const warning = !flagged.length
    ? null
    : flagged.length === 1
      ? openInternalNotes(flagged[0].id, input.notes, input.rounds).length === 1
        ? `1 post still has an unresolved internal note: ${titles}`
        : `1 post still has unresolved internal notes: ${titles}`
      : `${flagged.length} posts still have unresolved internal notes: ${titles}`;
  return {
    posts: going.length,
    versions,
    postsLine:
      going.length === 1
        ? versions > 1
          ? `1 post, with its ${versions} platform versions`
          : "1 post"
        : `${going.length} posts, each with its platform versions`,
    hidden: internal.length,
    hiddenLine: internal.length
      ? `${plural(internal.length, "internal note")} from ${authorsLine(internal, input.me)} will be hidden`
      : null,
    untilLine: `Link stays open until ${format(new Date(input.link.expires_at), "d MMM")}`,
    warning,
    drafts: input.posts.length - going.length,
  };
}

/** The message under the link, prefilled (24d); the team can change it. */
export const defaultMessage = (linkName: string, reviewer: string | null) =>
  `${reviewer ? `Hi ${reviewer}, here’s` : "Here’s"} ${linkName}. Approve each post or leave a note right on it. Takes about 5 minutes.`;

/** "Send Week 4 to Doug?", "Send Week 4 again?" (a later client round). */
export function sendTitle(linkName: string, reviewer: string | null, again: boolean) {
  if (again) return `Send ${linkName} to ${reviewer ?? "the client"} again?`;
  return `Send ${linkName} to ${reviewer ?? "the client"}?`;
}

// ───────────────────────────────────────────── the notes rail (24c)

export type RailGroup<N> = {
  round: RoundLike | null;
  /** "With Doug · 2nd look", "Internal review" (also for notes on a post in no link). */
  heading: string;
  current: boolean;
  /** Top-level notes, each with its replies and its pin's number (null: not on a spot). */
  notes: { note: N; number: number | null; replies: N[] }[];
  open: number;
  resolved: number;
  /** "Ryan and you · 3 resolved · hidden from client" (a collapsed group's line). */
  summary: string;
};

/**
 * The open post's notes for one platform (and the whole post's older notes), grouped by round: the current round
 * first, then the earlier ones, newest first. Numbers count the pinned top-level notes per round, oldest first: the
 * same numbers as the pins.
 */
export function railGroups<N extends Note & { created_at: string }>(input: {
  notes: readonly N[];
  rounds: readonly RoundLike[];
  currentRoundId: string | null;
  platform: ReviewPlatform | null;
  me: string | null;
  /** The link's reviewer ("With Doug"). */
  reviewer?: string | null;
}): RailGroup<N>[] {
  const here = input.notes.filter((n) => !n.platform || n.platform === input.platform);
  const byRound = new Map<string | null, N[]>();
  for (const n of here) byRound.set(n.round_id, [...(byRound.get(n.round_id) ?? []), n]);
  const groups: RailGroup<N>[] = [];
  for (const [roundId, list] of byRound) {
    const round = input.rounds.find((r) => r.id === roundId) ?? null;
    const tops = list
      .filter((n) => !n.parent_id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    // Numbers are the pins' numbers: only notes on a spot have one (the client's page counts the same way).
    let pinned = 0;
    const notes = tops.map((note) => ({
      note,
      number: note.pin_x != null ? ++pinned : null,
      replies: list
        .filter((r) => r.parent_id === note.id)
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
    }));
    // Replies whose note isn't on this platform's list still show, on their own.
    const open = tops.filter((n) => !n.resolved_at).length;
    const resolved = tops.length - open;
    const internal = !round || round.kind === "internal";
    const parts = [
      authorsLine(list, input.me),
      open ? `${open} open` : null,
      resolved ? `${resolved} resolved` : null,
      internal ? "hidden from client" : null,
    ].filter(Boolean);
    groups.push({
      round,
      heading: round ? roundName(round, input.reviewer ?? null) : "Internal review",
      current: !!round && round.id === input.currentRoundId,
      notes,
      open,
      resolved,
      summary: parts.join(" · "),
    });
  }
  return groups.sort(
    (a, b) =>
      Number(b.current) - Number(a.current) || (b.round?.number ?? 0) - (a.round?.number ?? 0),
  );
}

const VIEW_NAME: Partial<Record<NonNullable<ReviewComment["view"]>, string>> = {
  feed: "Feed",
  opened: "Opened",
  full: "Full screen",
  profile: "Profile",
};

/**
 * "Box · slide 1", "Pin · slide 2 · Opened", "Note" (where a note is, in the rail). Round D: a note left on a phone
 * view says which (Feed, Opened, Full screen); the Post view and older notes don't.
 */
export function placeLine(
  note: Pick<ReviewComment, "pin_x" | "box_w" | "slide"> & {
    view?: ReviewComment["view"];
  },
) {
  if (note.pin_x == null) return "Note";
  const where = note.view ? VIEW_NAME[note.view] : undefined;
  return `${note.box_w != null ? "Box" : "Pin"} · slide ${note.slide + 1}${where ? ` · ${where}` : ""}`;
}

/** "Hide from Doug" / "Hidden from Doug" (the eye toggle's label). */
export const hideLabel = (hidden: boolean, reviewer: string | null) =>
  `${hidden ? "Hidden from" : "Hide from"} ${reviewer ?? "the client"}`;

/** "Instagram" or "All platforms" (a rail group's platform). */
export const platformLabel = (p: ReviewPlatform | null) =>
  p ? REVIEW_PLATFORM_NAME[p] : "All platforms";
