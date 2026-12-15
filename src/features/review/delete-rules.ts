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

// ───────────────────────────────────────────── Polish round (16 Dec 2026): delete a link

/** The confirm for deleting a link: how many posts go with it, and whether the client loses the link. */
export function deleteLinkText(link: { name: string }, posts: number, sent: boolean) {
  const what =
    posts === 0
      ? "It has no posts."
      : posts === 1
        ? "Its 1 post goes with it: the images, videos and notes are deleted too."
        : `Its ${posts} posts go with it: their images, videos and notes are deleted too.`;
  return {
    title: `Delete “${link.name}”?`,
    description: `${what}${sent ? " The client’s link stops working." : ""} This can’t be undone.`,
    confirm:
      posts === 0
        ? "Delete link"
        : posts === 1
          ? "Delete link and 1 post"
          : `Delete link and ${posts} posts`,
  };
}
