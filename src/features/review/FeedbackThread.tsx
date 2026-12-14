// Review Part 2 (22a "Feedback"): a post's comments, oldest first, each with its pin number. Resolved ones fold
// away under "Resolved (N)", greyed. The same list on the client's link and in the team's composer (where each
// comment can be resolved or reopened).
// Round B2 (14 Dec): on a post with several platforms, each comment says which one it was left on ("on Instagram").
// Round C (15 Dec): replies (the team's, one level) show under their note; notes from earlier client rounds sit under
// "Earlier rounds", collapsed and read-only (the client's page; the team has the notes rail).
import { ChevronDown, Check, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { initialsFor } from "../../lib/auth/domain";
import { REVIEW_PLATFORM_NAME, type ReviewPlatform } from "./review-rules";
import { authorLabel, shortAgo } from "./review-share";

export type ThreadComment = {
  id: string;
  author_name: string;
  author_kind: "team" | "client";
  body: string;
  slide: number;
  pin_x: number | null;
  /** Round B2: the platform it was left on (null: the whole post). */
  platform?: ReviewPlatform | null;
  /** Round C: a box (null: a pin), a reply's note, the round's number. */
  box_w?: number | null;
  parent_id?: string | null;
  round?: number;
  resolved_at: string | null;
  created_at: string;
};

export function FeedbackThread({
  comments,
  earlier = [],
  pins,
  active,
  onPick,
  onResolve,
  many,
  platforms = false,
}: {
  comments: ThreadComment[];
  /** Round C: notes (and replies) from earlier rounds: collapsed, read-only. */
  earlier?: ThreadComment[];
  /** comment id → pin number */
  pins: Map<string, number>;
  active?: string | null;
  /** A pinned comment was picked: show its pin. */
  onPick?: (c: ThreadComment) => void;
  /** Team only. */
  onResolve?: (c: ThreadComment, resolved: boolean) => void;
  /** More than one slide: say which slide a pin is on. */
  many?: boolean;
  /** The post has several platforms: say which one each comment is on. */
  platforms?: boolean;
}) {
  const [showResolved, setShowResolved] = useState(false);
  const [showEarlier, setShowEarlier] = useState(false);
  // "20 min" stays right while the page is open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const tops = comments.filter((c) => !c.parent_id);
  const repliesTo = (c: ThreadComment) =>
    [...comments, ...earlier].filter((r) => r.parent_id === c.id);
  const open = tops.filter((c) => !c.resolved_at);
  const resolved = tops.filter((c) => c.resolved_at);
  // Earlier rounds, newest first.
  const earlierTops = earlier.filter((c) => !c.parent_id);
  const earlierRounds = [...new Set(earlierTops.map((c) => c.round ?? 0))].sort((a, b) => b - a);

  return (
    <div className="flex flex-col gap-4">
      {open.length === 0 && !resolved.length && (
        <p className="text-small text-muted">
          {earlier.length ? "No comments in this round yet." : "No comments yet."}
        </p>
      )}
      {open.length > 0 && (
        <ul aria-label="Comments" className="flex flex-col gap-4">
          {open.map((c) => (
            <CommentItem
              key={c.id}
              c={c}
              replies={repliesTo(c)}
              n={pins.get(c.id)}
              active={active === c.id}
              onPick={onPick}
              onResolve={onResolve}
              many={many}
              platforms={platforms}
              now={now}
            />
          ))}
        </ul>
      )}
      {resolved.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={showResolved}
            onClick={() => setShowResolved((v) => !v)}
            className="inline-flex min-h-11 items-center gap-1.5 text-small font-medium text-muted hover:text-ink md:min-h-8"
          >
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={`transition-transform motion-reduce:transition-none ${showResolved ? "rotate-180" : ""}`}
            />
            Resolved ({resolved.length})
          </button>
          {showResolved && (
            <ul aria-label="Resolved comments" className="mt-2 flex flex-col gap-4 opacity-60">
              {resolved.map((c) => (
                <CommentItem
                  key={c.id}
                  c={c}
                  replies={repliesTo(c)}
                  n={pins.get(c.id)}
                  onResolve={onResolve}
                  many={many}
                  platforms={platforms}
                  now={now}
                />
              ))}
            </ul>
          )}
        </div>
      )}
      {earlierTops.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={showEarlier}
            onClick={() => setShowEarlier((v) => !v)}
            className="inline-flex min-h-11 items-center gap-1.5 text-small font-medium text-muted hover:text-ink md:min-h-8"
          >
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={`transition-transform motion-reduce:transition-none ${showEarlier ? "rotate-180" : ""}`}
            />
            Earlier rounds ({earlierTops.length})
          </button>
          {showEarlier && (
            <div className="mt-2 flex flex-col gap-3">
              {earlierRounds.map((n) => (
                <section key={n} aria-label={`Round ${n}`} className="flex flex-col gap-2">
                  <h3 className="font-mono text-small text-muted-strong uppercase">
                    Round {n} · Read only
                  </h3>
                  <ul className="flex flex-col gap-4 opacity-70">
                    {earlierTops
                      .filter((c) => (c.round ?? 0) === n)
                      .map((c) => (
                        <CommentItem
                          key={c.id}
                          c={c}
                          replies={repliesTo(c)}
                          n={undefined}
                          many={many}
                          platforms={platforms}
                          now={now}
                        />
                      ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CommentItem({
  c,
  replies = [],
  n,
  active = false,
  onPick,
  onResolve,
  many,
  platforms,
  now,
}: {
  c: ThreadComment;
  replies?: ThreadComment[];
  n: number | undefined;
  active?: boolean;
  onPick?: (c: ThreadComment) => void;
  onResolve?: (c: ThreadComment, resolved: boolean) => void;
  many?: boolean;
  platforms?: boolean;
  now: number;
}) {
  return (
    <li data-testid="comment" className="flex gap-2.5">
      <Avatar
        initials={initialsFor(c.author_name, "")}
        tone={c.author_kind === "team" ? "user" : "brand"}
        size="md"
      />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-1.5 text-small">
          <span className="font-medium">{authorLabel(c)}</span>
          <span className="text-muted">{shortAgo(c.created_at, now)}</span>
          {n != null && (
            <button
              type="button"
              onClick={() => onPick?.(c)}
              aria-label={`Show ${c.box_w != null ? "box" : "pin"} ${n}${many ? ` on slide ${c.slide + 1}` : ""}`}
              className="-my-3 inline-flex min-h-11 min-w-11 items-center justify-center md:min-h-6 md:min-w-6"
            >
              <span
                className={`inline-flex size-5 items-center justify-center rounded-full bg-flash text-small text-ink ${active ? "ring-2 ring-ink" : ""}`}
              >
                {n}
              </span>
            </button>
          )}
          {n != null && many && <span className="text-muted">slide {c.slide + 1}</span>}
          {platforms && c.platform && (
            <span className="text-muted">on {REVIEW_PLATFORM_NAME[c.platform]}</span>
          )}
        </p>
        <p className="mt-1 text-body-sm break-words whitespace-pre-line">{c.body}</p>
        {replies.length > 0 && (
          <ul aria-label="Replies" className="mt-2 flex flex-col gap-2 border-l-2 border-line pl-3">
            {replies.map((r) => (
              <li key={r.id} data-testid="reply">
                <p className="flex flex-wrap items-center gap-x-1.5 text-small">
                  <span className="font-medium">{authorLabel(r)}</span>
                  <span className="text-muted">{shortAgo(r.created_at, now)}</span>
                </p>
                <p className="text-body-sm break-words whitespace-pre-line">{r.body}</p>
              </li>
            ))}
          </ul>
        )}
        {onResolve && (
          <button
            type="button"
            onClick={() => onResolve(c, !c.resolved_at)}
            className="-ml-1 inline-flex min-h-11 items-center gap-1 px-1 text-small font-medium text-muted hover:text-ink md:min-h-8"
          >
            {c.resolved_at ? (
              <RotateCcw size={13} aria-hidden="true" />
            ) : (
              <Check size={13} aria-hidden="true" />
            )}
            {c.resolved_at ? "Reopen" : "Resolve"}
          </button>
        )}
      </div>
    </li>
  );
}
