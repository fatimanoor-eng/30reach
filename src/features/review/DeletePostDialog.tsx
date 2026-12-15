// Overnight 1.2 (15 Dec 2026): delete a post or profile setup item, from its card's ⋯ menu on the link's page or from
// the editor. Our confirm (never a browser dialog), then its files come out of storage and the row goes (its
// versions and notes with it). The client stops seeing it at once.
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { deleteDescription, deleteLabel } from "./delete-rules";
import { itemTitle } from "./profile-rules";
import { type ReviewPost, useDeletePost } from "./review-api";

export function DeletePostDialog({
  post,
  clientId,
  onClose,
  onDeleted,
}: {
  /** The post to delete (null: closed). */
  post: ReviewPost | null;
  clientId: string | undefined;
  onClose: () => void;
  onDeleted: (post: ReviewPost) => void;
}) {
  const remove = useDeletePost(clientId);
  const [error, setError] = useState<string | null>(null);
  // Keep the last post while the dialog closes, so its text doesn't blank out.
  const [shown, setShown] = useState(post);
  if (post && post !== shown) setShown(post);
  const target = post ?? shown;
  if (!target) return null;
  return (
    <ConfirmDialog
      open={!!post}
      onClose={() => {
        if (remove.isPending) return;
        setError(null);
        onClose();
      }}
      title={`Delete “${itemTitle(target)}”?`}
      description={deleteDescription(target)}
      confirmLabel={remove.isPending ? "Deleting…" : deleteLabel(target)}
      busy={remove.isPending}
      onConfirm={() =>
        remove.mutate(target, {
          onSuccess: () => {
            setError(null);
            onDeleted(target);
          },
          onError: (e) => setError(e.message),
        })
      }
    >
      {error && (
        <p role="alert" className="text-small text-spark-text">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}
