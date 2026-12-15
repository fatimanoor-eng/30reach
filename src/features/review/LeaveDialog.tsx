// Overnight 1.2 (15 Dec 2026): leaving the editor with unsaved changes (Back, another post, any link in the app).
// Three clear ways out: Save (as the post is: a draft stays a draft, a post in review stays in review), Discard, or
// Keep editing. Save is off, with the reason, while the post can't be saved yet (an upload running, nothing in it…).
import { Trash2 } from "lucide-react";
import { Button } from "../../components/Button";
import { ResponsiveDialog } from "../../components/ResponsiveDialog";

export function LeaveDialog({
  open,
  isNew,
  saveLabel,
  blockedBy,
  resetNote,
  busy,
  onSave,
  onDiscard,
  onStay,
}: {
  open: boolean;
  /** Never saved: discarding removes everything, files included. */
  isNew: boolean;
  /** "Save draft" / "Save changes" / "Save and send back". */
  saveLabel: string;
  /** Why it can't be saved yet (first reason), or null. */
  blockedBy: string | null;
  /** "Saving sends Instagram back to Doug as To review." (or null) */
  resetNote: string | null;
  busy: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onStay: () => void;
}) {
  return (
    <ResponsiveDialog
      open={open}
      onClose={() => !busy && onStay()}
      title={isNew ? "Save this post first?" : "Save your changes?"}
      description={
        isNew
          ? "It isn’t saved yet. Discard removes it and the files you uploaded."
          : "You changed it since the last save. Discard goes back to the saved version."
      }
      cancelLabel="Keep editing"
      primary={{
        label: busy ? "Saving…" : saveLabel,
        onClick: onSave,
        disabled: busy || !!blockedBy,
        // Enter saves; Discard is never the button that's focused first.
        autoFocus: !blockedBy,
      }}
    >
      {blockedBy && (
        // Focused first while Save is off, so Discard is never what Enter presses.
        <p
          className="text-small text-spark-text outline-none"
          data-testid="leave-blocked"
          tabIndex={-1}
          data-autofocus=""
        >
          Can’t save yet: {blockedBy}.
        </p>
      )}
      {!blockedBy && resetNote && <p className="text-small text-muted">{resetNote}</p>}
      <Button
        variant="text"
        disabled={busy}
        onClick={onDiscard}
        icon={<Trash2 size={16} aria-hidden="true" />}
        className="self-start text-spark-text hover:text-spark-text"
      >
        {isNew ? "Discard post" : "Discard changes"}
      </Button>
    </ResponsiveDialog>
  );
}
