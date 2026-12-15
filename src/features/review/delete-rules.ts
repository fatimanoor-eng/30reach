// Overnight 1.2 (15 Dec 2026): the words for deleting a post or profile setup item (DeletePostDialog, the cards' menu).
import type { ReviewPost } from "./review-api";

/** "Delete post" / "Delete profile setup" (the menu item and the red button). */
export const deleteLabel = (post: Pick<ReviewPost, "kind">) =>
  post.kind === "profile" ? "Delete profile setup" : "Delete post";

/** What the confirm says happens (DeletePostDialog.test.ts). */
export function deleteDescription(post: Pick<ReviewPost, "sent_at" | "status" | "kind">): string {
  const what = post.kind === "profile" ? "its images, bio" : "its images, video";
  const seen = post.sent_at && post.status === "in_review";
  return seen
    ? `The client stops seeing it on the link. ${what[0].toUpperCase()}${what.slice(1)} and notes are deleted too. This can’t be undone.`
    : `${what[0].toUpperCase()}${what.slice(1)} and notes are deleted too. This can’t be undone.`;
}
