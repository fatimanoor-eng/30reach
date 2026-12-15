// Review v2, Round C (Figma 24d "Round 1 to Round 2: what Doug will see, internal notes hidden, a warning for anything
// unresolved, a ready message", 15 Dec 2026). "Send to client" (and later "Send again") starts the next client round
// (send_review_round), then copies the link, or the message and the link. Nothing is emailed. A post with an
// unresolved internal note is a warning, not a block.
import { Check, Link2, Send } from "lucide-react";
import { useId, useState } from "react";
import { ResponsiveDialog } from "../../../components/ResponsiveDialog";
import { useToast } from "../../../components/toast-context";
import { useAuth } from "../../../lib/auth/auth-context";
import {
  type ReviewComment,
  type ReviewLink,
  type ReviewPost,
  type ReviewRound,
  reviewUrl,
  useSendRound,
} from "../review-api";
import { defaultMessage, lookOf, ordinal, sendSummary, sendTitle } from "../round-rules";
import { cardTitle } from "./link-summary";

const MESSAGE_MAX = 1000;

export function SendDialog({
  open,
  onClose,
  clientId,
  link,
  posts,
  notes,
  rounds,
  again,
}: {
  open: boolean;
  onClose: () => void;
  clientId: string;
  link: ReviewLink;
  posts: ReviewPost[];
  notes: ReviewComment[];
  rounds: ReviewRound[];
  /** A later client round ("Send again"). */
  again: boolean;
}) {
  const toast = useToast();
  const { user } = useAuth();
  const send = useSendRound(clientId);
  const id = useId();
  const reviewer = link.reviewer_name;
  const [message, setMessage] = useState(() => defaultMessage(link.name, reviewer));
  const summary = sendSummary({
    link,
    posts,
    notes,
    rounds,
    me: user?.id ?? null,
    title: cardTitle,
  });
  const who = reviewer ?? "the client";
  // Polish round (16 Dec): rounds in plain words. The next round's look (Round 2 = the first look).
  const nextLook = lookOf({ number: Math.max(1, ...rounds.map((r) => r.number)) + 1 });
  const lookWords = nextLook > 1 ? ` for a ${ordinal(nextLook)} look` : "";
  const close = () => {
    if (!send.isPending) onClose();
  };

  const go = (withMessage: boolean) => {
    if (send.isPending || !summary.posts) return;
    const text = message.trim().slice(0, MESSAGE_MAX);
    send.mutate(
      { linkId: link.id, message: withMessage ? text : "" },
      {
        onSuccess: async () => {
          const url = reviewUrl(link.share_token);
          let copied = true;
          try {
            await navigator.clipboard.writeText(withMessage && text ? `${text}\n\n${url}` : url);
          } catch {
            copied = false;
          }
          toast.show({
            title: copied
              ? `Sent to ${who}${lookWords}. ${withMessage && text ? "Link and message" : "Link"} copied.`
              : `Sent to ${who}${lookWords}. Couldn’t copy: use Copy link.`,
            pose: copied ? "success" : "error",
          });
          onClose();
        },
        onError: (e) => toast.show({ title: e.message, pose: "error" }),
      },
    );
  };

  return (
    <ResponsiveDialog
      open={open}
      onClose={close}
      size="lg"
      title={sendTitle(link.name, reviewer, again)}
      description={
        again
          ? `This starts ${who === "the client" ? "the client’s" : `${who}’s`} ${ordinal(nextLook)} look. ${who === "the client" ? "The client sees" : `${who} sees`} what’s below on the same link, with the notes from earlier looks.`
          : `${who === "the client" ? "The client only sees" : `${who} only sees`} what’s below, nothing from your internal review.`
      }
      cancelLabel={null}
      primary={{
        label: send.isPending ? "Sending…" : "Copy link and message",
        icon: <Send size={16} aria-hidden="true" />,
        onClick: () => go(true),
        disabled: send.isPending || !summary.posts,
      }}
      footer={
        <button
          type="button"
          onClick={() => go(false)}
          disabled={send.isPending || !summary.posts}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-control border border-line bg-surface px-4 text-body-sm font-medium hover:bg-soft disabled:opacity-40 md:min-h-10 md:w-auto"
        >
          <Link2 size={16} aria-hidden="true" />
          Just copy the link
        </button>
      }
    >
      <ul
        aria-label="What’s sent"
        className="flex flex-col gap-2.5 rounded-card bg-soft/60 p-4 text-body-sm"
      >
        <Line ok>{summary.posts ? summary.postsLine : "No posts in review in this link yet"}</Line>
        {summary.hiddenLine && <Line ok>{summary.hiddenLine}</Line>}
        <Line ok>{summary.untilLine}</Line>
        {summary.warning && <Line ok={false}>{summary.warning}</Line>}
        {summary.drafts > 0 && (
          <Line ok>
            {summary.drafts === 1
              ? "1 draft stays with the team"
              : `${summary.drafts} drafts stay with the team`}
          </Line>
        )}
      </ul>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-message`} className="text-small font-medium">
          Message with the link (optional)
        </label>
        <textarea
          id={`${id}-message`}
          rows={3}
          value={message}
          maxLength={MESSAGE_MAX}
          onChange={(e) => setMessage(e.target.value)}
          className="min-h-11 resize-y rounded-control border border-line bg-surface px-3.5 py-2.5 text-body-sm outline-none focus:border-ink"
        />
      </div>
    </ResponsiveDialog>
  );
}

function Line({ ok, children }: { ok: boolean; children: string }) {
  return (
    <li className={`flex items-start gap-2.5 ${ok ? "" : "text-spark-text"}`}>
      <span
        aria-hidden="true"
        className={`mt-px inline-flex size-5 shrink-0 items-center justify-center rounded-full ${
          ok ? "bg-status-approved text-fresh" : "bg-spark-tint font-medium text-spark-text"
        }`}
      >
        {ok ? <Check size={12} /> : "!"}
      </span>
      <span>{children}</span>
    </li>
  );
}
