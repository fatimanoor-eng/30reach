// Review flow (3 Dec 2026): the Posts view's filters. Pure: tested in posts-logic.test.ts.
import type { VisualReview } from "./review-api";
import type { VisualRow } from "./studio-api";

export type PostsFilter = "waiting" | "in_review" | "approved" | "posted" | "drafts" | "archived";

export const FILTER_LABEL: Record<PostsFilter, string> = {
  waiting: "Waiting for me",
  in_review: "In review",
  approved: "Approved",
  posted: "Posted",
  drafts: "Drafts",
  archived: "Archived",
};

/** A review row with its post (the Posts view loads them for the whole client in one go). */
export type ClientReview = VisualReview & { visual_id: string };

type Row = Pick<VisualRow, "id" | "status" | "created_by" | "changes_by" | "archived_at">;

/**
 * Waiting for me: a post I was asked to review and haven't answered, or my post that came back with changes
 * (I sent it, or made it and nobody else sent it).
 */
export function waitingForMe(row: Row, reviews: readonly ClientReview[], me: string): boolean {
  const mine = reviews.filter((r) => r.visual_id === row.id);
  if (row.status === "in_review") return mine.some((r) => !r.done_at && r.reviewer_id === me);
  if (row.status === "changes_requested") {
    if (row.changes_by === me) return false;
    const senders = mine.map((r) => r.requested_by).filter(Boolean);
    return senders.length ? senders.includes(me) : row.created_by === me;
  }
  return false;
}

export function inFilter(
  f: PostsFilter,
  row: Row,
  reviews: readonly ClientReview[],
  me: string,
): boolean {
  // 4 Dec: archived posts show only under Archived.
  if (f === "archived") return !!row.archived_at;
  if (row.archived_at) return false;
  switch (f) {
    case "waiting":
      return waitingForMe(row, reviews, me);
    case "in_review":
      return row.status === "in_review";
    case "approved":
      return row.status === "approved";
    case "posted":
      return row.status === "posted";
    case "drafts":
      return row.status === "draft" || row.status === "changes_requested";
  }
}

/**
 * The pills in order, with counts. "Waiting for me" comes first when it has posts, last when it's empty.
 * The one picked first: Waiting for me when it has posts, else the first with posts (else Drafts).
 */
export function filters(rows: readonly Row[], reviews: readonly ClientReview[], me: string) {
  const count = (f: PostsFilter) => rows.filter((r) => inFilter(f, r, reviews, me)).length;
  const rest: PostsFilter[] = ["in_review", "approved", "posted", "drafts"];
  const waiting = count("waiting");
  const order: PostsFilter[] = waiting ? ["waiting", ...rest] : [...rest, "waiting"];
  // Archived (4 Dec) shows last, only when something is archived.
  const archived = count("archived");
  const shown: PostsFilter[] = archived ? [...order, "archived"] : order;
  const list = shown.map((id) => ({
    id,
    label: FILTER_LABEL[id],
    count: id === "waiting" ? waiting : count(id),
  }));
  const first = list.find((f) => f.count > 0)?.id ?? "drafts";
  return { list, first };
}

export const isFilter = (s: string | null): s is PostsFilter => !!s && s in FILTER_LABEL;
