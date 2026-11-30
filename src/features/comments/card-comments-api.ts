// Card comments (N2) and review requests (N3). SQL: supabase/migrations/*_comments_reviews.sql.
// Notifications are written by database triggers / send_card, never from here.
import { useQuery, type QueryKey } from "@tanstack/react-query";
import { supabase } from "../../lib/supabase";

export type CardComment = {
  id: string;
  card_id: string;
  parent_id: string | null;
  author_id: string | null;
  body: string;
  mentions: string[];
  resolved_at: string | null;
  created_at: string;
  author: { full_name: string | null; email: string } | null;
};

export const cardCommentsKey = (cardId: string | null): QueryKey => ["card_comments", cardId];

/** A card's comments and replies, oldest first. */
export function useCardComments(cardId: string | null) {
  return useQuery({
    queryKey: cardCommentsKey(cardId),
    enabled: !!cardId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("card_comments")
        .select(
          "id, card_id, parent_id, author_id, body, mentions, resolved_at, created_at, author:profiles!card_comments_author_id_fkey(full_name, email)",
        )
        .eq("card_id", cardId!)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as unknown as CardComment[];
    },
  });
}

/** author_id defaults to you in the database; the trigger checks replies and notifies people. */
export async function addCardComment(
  cardId: string,
  body: string,
  mentions: string[],
  parentId: string | null = null,
): Promise<void> {
  const { error } = await supabase
    .from("card_comments")
    .insert({ card_id: cardId, parent_id: parentId, body, mentions });
  if (error) throw error;
}

/** Resolve (or reopen) a thread. The database records who. */
export async function setResolved(commentId: string, resolved: boolean): Promise<void> {
  const { error } = await supabase
    .from("card_comments")
    .update({ resolved_at: resolved ? new Date().toISOString() : null })
    .eq("id", commentId);
  if (error) throw error;
}

/** Top-level comments with their replies, in order. */
export function threadsOf(comments: CardComment[]) {
  const replies = new Map<string, CardComment[]>();
  for (const c of comments)
    if (c.parent_id) replies.set(c.parent_id, [...(replies.get(c.parent_id) ?? []), c]);
  return comments
    .filter((c) => !c.parent_id)
    .map((c) => ({ comment: c, replies: replies.get(c.id) ?? [] }));
}

// ───────────────────────────── review requests (N3)

export type ReviewKind = "approve" | "look";

export type CardReview = {
  id: string;
  reviewer_id: string;
  kind: ReviewKind;
  note: string | null;
  requested_at: string;
  reviewer: { full_name: string | null; email: string } | null;
  requester: { full_name: string | null; email: string } | null;
};

export const cardReviewsKey = (cardId: string | null): QueryKey => ["card_reviews", cardId];

/** Open requests on a card (approved cards have none), newest first. */
export function useCardReviews(cardId: string | null) {
  return useQuery({
    queryKey: cardReviewsKey(cardId),
    enabled: !!cardId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("card_reviews")
        .select(
          "id, reviewer_id, kind, note, requested_at, reviewer:profiles!card_reviews_reviewer_id_fkey(full_name, email), requester:profiles!card_reviews_requested_by_fkey(full_name, email)",
        )
        .eq("card_id", cardId!)
        .is("done_at", null)
        .order("requested_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as CardReview[];
    },
  });
}

/** Ask people to approve / have a look (send_card); returns how many were asked. */
export async function sendCard(
  cardId: string,
  people: string[],
  kind: ReviewKind,
  note: string,
): Promise<number> {
  const { data, error } = await supabase.rpc("send_card", {
    p_card: cardId,
    p_people: people,
    p_kind: kind,
    p_note: note.trim() || null,
  });
  if (error) throw error;
  return Number(data ?? 0);
}

/** "Send to Ryan" / "Send to 2 people" / "Send" (20d button). */
export function sendLabel(names: string[]) {
  if (names.length === 1) return `Send to ${names[0]}`;
  if (names.length > 1) return `Send to ${names.length} people`;
  return "Send";
}
