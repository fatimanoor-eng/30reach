// Polish round (16 Dec 2026): delete a review link, from its row's ⋯ menu on Review or from Link settings. Our confirm
// (never a browser dialog) says how many posts go with it; their files come out of storage, then the posts and the
// link go together (delete_review_link).
import { useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { deleteLinkText } from "../delete-rules";
import { type ReviewLink, useDeleteLink } from "../review-api";

export function DeleteLinkDialog({
  link,
  postIds,
  sent,
  clientId,
  onClose,
  onDeleted,
}: {
  /** The link to delete (null: closed). */
  link: ReviewLink | null;
  /** Every post on the link (drafts in it too). */
  postIds: string[];
  /** It went to the client (a client round): the confirm says their link stops working. */
  sent: boolean;
  clientId: string | undefined;
  onClose: () => void;
  onDeleted: (link: ReviewLink, posts: number) => void;
}) {
  const remove = useDeleteLink(clientId);
  const [error, setError] = useState<string | null>(null);
  // Keep the last link while the dialog closes, so its text doesn't blank out.
  const [shown, setShown] = useState(link);
  if (link && link !== shown) setShown(link);
  const target = link ?? shown;
  if (!target) return null;
  const text = deleteLinkText(target, postIds.length, sent);
  return (
    <ConfirmDialog
      open={!!link}
      onClose={() => {
        if (remove.isPending) return;
        setError(null);
        onClose();
      }}
      title={text.title}
      description={text.description}
      confirmLabel={remove.isPending ? "Deleting…" : text.confirm}
      busy={remove.isPending}
      onConfirm={() =>
        // mutateAsync, not mutate's own callbacks: the cache drops the link at once, and a page that
        // stops rendering this dialog would otherwise never hear it was deleted (and never move on).
        remove
          .mutateAsync({ link: target, postIds })
          .then((n) => {
            setError(null);
            onDeleted(target, n);
          })
          .catch((e: Error) => setError(e.message))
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
