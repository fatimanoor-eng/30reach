// Studio S3 + S4 (3 Dec 2026, Figma 19b, 19j, 19k, M28c): the review pieces shared by the post maker and the
// canvas in Studio chat. Status pill, the approved / posted line, Approve (with an optional note), Send for
// review (the cards' popover), Mark as posted, Make a copy, and the checks list.
import { useQueryClient } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, CircleDashed, LoaderCircle } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useNavigate } from "react-router";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { ResponsiveDialog } from "../../components/ResponsiveDialog";
import { useToast } from "../../components/toast-context";
import { initialsFor } from "../../lib/auth/domain";
import { useClientPath } from "../../lib/useClient";
import { SendCard } from "../comments/SendCard";
import { copyVisual, useReviewActions } from "./review-api";
import { approvedLine, type CheckRow, POSTED_LINE } from "./review-logic";
import { visualKey, type VisualRow } from "./studio-api";
import { useReview } from "./use-review";

/** 19j / 19k pill: grey dot for Draft / In review, dark with a Flash dot once approved. */
export function StatusPill({ row, extra }: { row: VisualRow; extra?: ReactNode }) {
  const { line, status } = useReview(row);
  const dark = status === "approved" || status === "posted";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-small ${dark ? "bg-ink text-white" : "bg-soft text-ink"}`}
    >
      <span
        aria-hidden="true"
        className={`size-1.5 rounded-full ${dark ? "bg-flash" : status === "in_review" ? "bg-amber" : "bg-muted"}`}
      />
      <span>
        {line}
        {extra}
      </span>
    </span>
  );
}

/** 19k: "Ryan approved it: “…”. Editing now makes a new version and asks again." · posted: locked. */
export function ReviewNote({ row, className = "" }: { row: VisualRow; className?: string }) {
  const { names } = useReview(row);
  const navigate = useNavigate();
  const path = useClientPath();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [copying, setCopying] = useState(false);
  if (row.status !== "approved" && row.status !== "posted") return null;
  const who = row.approved_by ? names.get(row.approved_by) : null;
  async function copy() {
    setCopying(true);
    try {
      const c = await copyVisual(row);
      queryClient.setQueryData(visualKey(c.id), c);
      navigate(path(`/studio/${c.id}`));
    } catch {
      toast.show({ title: "Couldn’t make a copy. Try again.", pose: "error" });
    } finally {
      setCopying(false);
    }
  }
  return (
    <div
      className={`flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface px-4 py-3 ${className}`}
    >
      {row.status === "approved" && who && (
        <Avatar initials={initialsFor(who, "")} tone="user" size="md" />
      )}
      <p className="min-w-0 flex-1 text-body-sm">
        {row.status === "posted"
          ? POSTED_LINE
          : approvedLine({ approvedBy: row.approved_by, note: row.approval_note, names })}
      </p>
      {row.status === "posted" && (
        <Button variant="secondary" onClick={() => void copy()} disabled={copying}>
          {copying ? "Copying…" : "Make a copy"}
        </Button>
      )}
    </div>
  );
}

/** Send for review: the cards' popover (tablet / desktop, above the button) or sheet (phones). */
export function SendForReviewButton({
  row,
  fullWidth = false,
  className = "",
  placement = "above",
}: {
  row: VisualRow;
  fullWidth?: boolean;
  className?: string;
  /** The post maker's header opens it below (19j); the canvas above. */
  placement?: "above" | "below";
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`relative ${fullWidth ? "w-full" : ""} ${className}`}>
      <Button
        variant="secondary"
        fullWidth={fullWidth}
        data-send-trigger
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        Send for review
      </Button>
      <SendCard
        open={open}
        onClose={() => setOpen(false)}
        visualId={row.id}
        placement={placement}
      />
    </div>
  );
}

/** Approve (19k), with an optional short note shown on the approved line. */
export function ApproveButton({ row, fullWidth = false }: { row: VisualRow; fullWidth?: boolean }) {
  const { approve } = useReviewActions(row);
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  return (
    <>
      <Button fullWidth={fullWidth} onClick={() => setOpen(true)}>
        Approve
      </Button>
      <ResponsiveDialog
        open={open}
        onClose={() => !approve.isPending && setOpen(false)}
        title="Approve this post?"
        description="Add a note if you like. Editing it later sends it back for review."
        primary={{
          label: approve.isPending ? "Approving…" : "Approve",
          disabled: approve.isPending,
          onClick: () =>
            approve.mutate(note, {
              onSuccess: () => {
                setOpen(false);
                toast.show({ title: "Approved", pose: "success" });
              },
              onError: () =>
                toast.show({ title: "Couldn’t approve it. Try again.", pose: "error" }),
            }),
        }}
      >
        <textarea
          value={note}
          maxLength={300}
          rows={2}
          onChange={(e) => setNote(e.target.value)}
          placeholder="A note (optional), e.g. Love the dark cover."
          aria-label="Note (optional)"
          className="w-full rounded-control border border-line bg-surface px-3.5 py-2.5 text-body-sm outline-none placeholder:text-muted focus:border-ink"
        />
      </ResponsiveDialog>
    </>
  );
}

/** 19k: Mark as posted (the attached card moves to Posted too). */
export function MarkPostedButton({
  row,
  fullWidth = false,
}: {
  row: VisualRow;
  fullWidth?: boolean;
}) {
  const { posted } = useReviewActions(row);
  const toast = useToast();
  return (
    <Button
      variant="secondary"
      fullWidth={fullWidth}
      disabled={posted.isPending}
      onClick={() =>
        posted.mutate(undefined, {
          onSuccess: () =>
            toast.show({
              title: row.card_id ? "Marked as posted, and its card too" : "Marked as posted",
              pose: "success",
            }),
          onError: () =>
            toast.show({ title: "Couldn’t mark it posted. Try again.", pose: "error" }),
        })
      }
    >
      {posted.isPending ? "Marking…" : "Mark as posted"}
    </Button>
  );
}

// ───────────────────────────────────────────── checks (S3)

/** The 19b list: tick, amber with what to look at, Checking…, or Couldn't check · Try again. */
export function ChecksList({
  rows,
  onRetry,
  className = "",
}: {
  rows: CheckRow[];
  onRetry: () => void;
  className?: string;
}) {
  return (
    <ul aria-label="Checks" className={`flex flex-col gap-2 ${className}`}>
      {rows.map((c) => (
        <li key={c.id} className="text-body-sm">
          <span className="flex items-center gap-2">
            {c.state === "ok" ? (
              <CircleCheck size={16} aria-hidden="true" className="shrink-0" />
            ) : c.state === "checking" ? (
              <LoaderCircle
                size={16}
                aria-hidden="true"
                className="shrink-0 animate-spin text-muted motion-reduce:animate-none"
              />
            ) : c.state === "unset" ? (
              <CircleDashed size={16} aria-hidden="true" className="shrink-0 text-muted" />
            ) : (
              <CircleAlert size={16} aria-hidden="true" className="shrink-0 text-amber-text" />
            )}
            <span className={c.state === "unset" || c.state === "checking" ? "text-muted" : ""}>
              {c.label}
              {c.state === "checking" && " · checking…"}
              {c.state === "flagged" && <span className="sr-only"> (needs a look)</span>}
            </span>
            {c.state === "failed" && (
              <span className="text-muted">
                · couldn’t check{" "}
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex min-h-11 items-center font-medium text-ink underline md:min-h-0"
                >
                  Try again
                </button>
              </span>
            )}
          </span>
          {c.note && <span className="mt-0.5 block pl-6 text-small text-muted">{c.note}</span>}
          {!!c.issues?.length && (
            <ul className="mt-1 flex flex-col gap-1 pl-6">
              {c.issues.map((i) => (
                <li key={i.quote} className="text-small text-amber-text">
                  “{i.quote}”: <span className="text-muted">{i.why}</span>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}
