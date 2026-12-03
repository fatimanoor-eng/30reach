import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { initialsFor } from "../../lib/auth/domain";
import { useTeam } from "../settings/settings-api";
import { timeLabel } from "../notifications/notify-format";
import {
  addComment,
  type CardComment,
  type CommentTarget,
  commentsKey,
  setResolved,
  threadsOf,
  useComments,
} from "./card-comments-api";
import { MentionComposer } from "./MentionComposer";
import { mentionParts } from "./mentions";

const nameOf = (c: CardComment) =>
  c.author?.full_name?.trim().split(/\s+/)[0] || c.author?.email.split("@")[0] || "Someone";

/**
 * A card's comments (Figma 20b Comments tab; M25 phone sheet): threads oldest first, one level of
 * replies, Reply and Resolve, @mentions highlighted. Resolved threads fold away under "N resolved".
 * `highlight` (a notification's ?comment=) scrolls to that comment and marks it.
 * Review flow (3 Dec): the same thread on a Studio post (`visualId`).
 */
export function CardComments({
  cardId,
  visualId,
  highlight,
  variant = "panel",
}: {
  cardId?: string;
  visualId?: string;
  highlight?: string | null;
  variant?: "panel" | "sheet";
}) {
  const target: CommentTarget = visualId
    ? { kind: "visual", id: visualId }
    : { kind: "card", id: cardId ?? "" };
  const comments = useComments(target);
  const team = useTeam();
  const queryClient = useQueryClient();
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const [resolveFailed, setResolveFailed] = useState(false);

  const refresh = () => queryClient.invalidateQueries({ queryKey: commentsKey(target) });
  // Labels a mention can have been written with: first name and full name.
  const labelsById = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const p of team.data ?? []) {
      const full = p.full_name?.trim().replace(/\s+/g, " ");
      m.set(p.id, [full?.split(" ")[0] ?? p.email.split("@")[0], ...(full ? [full] : [])]);
    }
    return m;
  }, [team.data]);

  const threads = useMemo(() => threadsOf(comments.data ?? []), [comments.data]);
  const open = threads.filter((t) => !t.comment.resolved_at);
  const resolved = threads.filter((t) => t.comment.resolved_at);
  // A link to a resolved comment opens the resolved list.
  const highlightResolved =
    !!highlight && resolved.some((t) => [t.comment, ...t.replies].some((c) => c.id === highlight));

  const resolve = async (id: string, value: boolean) => {
    setResolveFailed(false);
    try {
      await setResolved(id, value, target.kind);
      await refresh();
    } catch {
      setResolveFailed(true);
    }
  };

  const post = async (body: string, mentions: string[], parent: string | null = null) => {
    await addComment(target, body, mentions, parent);
    if (parent) setReplyTo(null);
    await refresh();
  };

  const renderThread = ({ comment, replies }: (typeof threads)[number]) => (
    <li key={comment.id} className="flex flex-col gap-3">
      <Comment
        c={comment}
        labels={comment.mentions.flatMap((id) => labelsById.get(id) ?? [])}
        highlight={highlight === comment.id}
        actions={
          <>
            <button
              type="button"
              onClick={() => setReplyTo(comment.id)}
              className="min-h-11 min-w-11 text-left font-medium text-blue hover:underline md:min-h-0 md:min-w-0"
            >
              Reply
            </button>
            <button
              type="button"
              onClick={() => void resolve(comment.id, !comment.resolved_at)}
              className="min-h-11 min-w-11 text-left text-muted hover:text-ink md:min-h-0 md:min-w-0"
            >
              {comment.resolved_at ? "Reopen" : "Resolve"}
            </button>
          </>
        }
      />
      {(replies.length > 0 || replyTo === comment.id) && (
        <ul className="ml-8 flex flex-col gap-3 md:ml-9">
          {replies.map((r) => (
            <li key={r.id}>
              <Comment
                c={r}
                labels={r.mentions.flatMap((id) => labelsById.get(id) ?? [])}
                highlight={highlight === r.id}
                actions={
                  <button
                    type="button"
                    onClick={() => setReplyTo(comment.id)}
                    className="min-h-11 min-w-11 text-left font-medium text-blue hover:underline md:min-h-0 md:min-w-0"
                  >
                    Reply
                  </button>
                }
              />
            </li>
          ))}
          {replyTo === comment.id && (
            <li>
              <MentionComposer
                variant={variant === "sheet" ? "compact" : "full"}
                autoFocus
                label={`Reply to ${nameOf(comment)}`}
                placeholder={`Reply to ${nameOf(comment)}…`}
                submitLabel="Reply"
                onCancel={() => setReplyTo(null)}
                onSubmit={(body, mentions) => post(body, mentions, comment.id)}
              />
            </li>
          )}
        </ul>
      )}
    </li>
  );

  let list;
  if (comments.isPending) {
    list = (
      <div aria-busy="true" aria-label="Loading comments" className="flex flex-col gap-4">
        {[0, 1].map((i) => (
          <div key={i} className="flex gap-2.5">
            <div className="size-6 rounded-full bg-soft motion-safe:animate-pulse" />
            <div className="h-10 flex-1 rounded-control bg-soft motion-safe:animate-pulse" />
          </div>
        ))}
      </div>
    );
  } else if (comments.isError) {
    list = (
      <p className="text-small text-muted">
        Comments didn’t load.{" "}
        <button
          type="button"
          onClick={() => void comments.refetch()}
          className="min-h-11 text-blue hover:underline md:min-h-0"
        >
          Try again
        </button>
      </p>
    );
  } else if (threads.length === 0) {
    list = (
      <p className="text-small text-muted">
        No comments yet. Type @ to ask someone on the team; they get a notification.
      </p>
    );
  } else {
    list = (
      <>
        {open.length > 0 ? (
          <ul className="flex flex-col gap-5">{open.map(renderThread)}</ul>
        ) : (
          <p className="text-small text-muted">Everything here is resolved.</p>
        )}
        {resolved.length > 0 && (
          <div className="flex flex-col gap-4">
            <button
              type="button"
              aria-expanded={showResolved || highlightResolved}
              onClick={() => setShowResolved((s) => !s)}
              className="min-h-11 self-start mono-label text-muted hover:text-ink md:min-h-0"
            >
              {resolved.length} resolved · {showResolved || highlightResolved ? "Hide" : "Show"}
            </button>
            {(showResolved || highlightResolved) && (
              <ul className="flex flex-col gap-5 opacity-80">{resolved.map(renderThread)}</ul>
            )}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {list}
      {resolveFailed && (
        <p role="alert" className="text-small text-spark">
          Couldn’t change it. Check your connection and try again.
        </p>
      )}
      <MentionComposer
        variant={variant === "sheet" ? "compact" : "full"}
        submitLabel={variant === "sheet" ? "Send" : "Comment"}
        onSubmit={(body, mentions) => post(body, mentions)}
      />
    </div>
  );
}

function Comment({
  c,
  labels,
  highlight,
  actions,
}: {
  c: CardComment;
  labels: string[];
  highlight: boolean;
  actions: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (highlight) ref.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [highlight]);
  const name = nameOf(c);
  return (
    <div
      ref={ref}
      id={`comment-${c.id}`}
      className={`flex gap-2.5 rounded-control ${highlight ? "-m-2 bg-flash/20 p-2" : ""}`}
    >
      <Avatar
        initials={initialsFor(c.author?.full_name ?? null, c.author?.email ?? "?")}
        tone="user"
        size="md"
        className="max-md:size-7"
      />
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-2">
          <span className="text-body-sm font-medium">{name}</span>
          <span className="mono-label text-muted">{timeLabel(c.created_at)}</span>
        </p>
        <p className="mt-0.5 text-body-sm break-words whitespace-pre-line">
          {mentionParts(c.body, labels).map((p, i) =>
            p.mention ? (
              <span key={i} className="font-medium text-blue">
                {p.text}
              </span>
            ) : (
              <span key={i}>{p.text}</span>
            ),
          )}
        </p>
        <p className="mt-1 flex items-center gap-3 text-small">{actions}</p>
      </div>
    </div>
  );
}
