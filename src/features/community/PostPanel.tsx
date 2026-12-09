import { Check, Copy, ExternalLink } from "lucide-react";
import { Avatar } from "../../components/Avatar";
import { BlipIdle, BlipThinking } from "../../components/blip/BlipPoses";
import { Button } from "../../components/Button";
import { buttonClass } from "../../components/button-class";
import { plural } from "../../lib/format";
import {
  commentNote,
  type CommunityPost,
  type CommunityStatus,
  postAge,
  type WeekTally,
} from "./community-feed";
import { COMMUNITY_PLATFORM_NAME } from "./community-rules";
import type { useCommentDraft } from "./useCommentDraft";

export type DraftState = ReturnType<typeof useCommentDraft>;

/** "2 h ago", or "20 Nov" for older marks. */
const markedAgo = (iso: string, now: Date) => {
  const age = postAge(iso, now);
  return /\d (min|h|d)$/.test(age) ? `${age} ago` : age;
};

/** The post's words in full, quoted (21a panel: grey rule on the left). */
export function PostQuote({ post: p }: { post: CommunityPost }) {
  const title = p.title.trim();
  const body = p.body.trim();
  return (
    <blockquote className="border-l-2 border-line pl-4 text-body-sm break-words whitespace-pre-line text-muted">
      {title && <p className="text-ink">{title}</p>}
      {body && <p className={title ? "mt-2 line-clamp-[12]" : "line-clamp-[16]"}>{body}</p>}
      {!title && !body && <p>(No text)</p>}
    </blockquote>
  );
}

const MODES = [
  { mode: "shorter", label: "Shorter" },
  { mode: "warmer", label: "Warmer" },
  { mode: "question", label: "Add a question" },
] as const;

/**
 * "Blip's draft" (21a / 19e): Rewrite top right, the comment in an editable box, Shorter / Warmer / Add a
 * question, and the platform note. Blip thinks while it writes; a failure says why in Blip's words.
 */
export function BlipDraft({ post, draft }: { post: CommunityPost; draft: DraftState }) {
  const boxId = `draft-${post.id}`;
  return (
    <section aria-labelledby={`${boxId}-label`} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h3 id={`${boxId}-label`} className="flex items-center gap-2 text-body-sm font-medium">
          {draft.busy ? (
            <BlipThinking className="h-auto w-6" />
          ) : (
            <BlipIdle still className="h-auto w-6" />
          )}
          Blip’s draft
        </h3>
        {!draft.empty && (
          <Button variant="text" onClick={() => draft.run("rewrite")} disabled={draft.busy}>
            Rewrite
          </Button>
        )}
      </div>

      {draft.busy && !draft.text ? (
        <p
          aria-live="polite"
          className="rounded-tile border border-line px-4 py-3 text-body-sm text-muted"
        >
          Blip’s writing a comment…
        </p>
      ) : draft.empty ? (
        <div className="flex flex-col items-start gap-2 rounded-tile border border-line px-4 py-3">
          {draft.error && (
            <p role="alert" className="text-small text-spark-text">
              {draft.error}
            </p>
          )}
          <Button variant="secondary" onClick={() => draft.run("draft")}>
            {draft.error ? "Try again" : "Draft a comment"}
          </Button>
        </div>
      ) : (
        <>
          <label htmlFor={boxId} className="sr-only">
            Comment to post (you can edit it)
          </label>
          <textarea
            id={boxId}
            value={draft.text}
            onChange={(e) => draft.setText(e.target.value)}
            rows={6}
            aria-busy={draft.busy || undefined}
            className={`field-sizing-content min-h-24 w-full resize-none rounded-tile border border-ink bg-surface px-4 py-3 text-body-sm outline-none focus:ring-1 focus:ring-ink ${
              draft.busy ? "opacity-60" : ""
            }`}
          />
          {draft.error && (
            <p role="alert" className="text-small text-spark-text">
              {draft.error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {MODES.map((m) => (
              <button
                key={m.mode}
                type="button"
                disabled={draft.busy}
                onClick={() => draft.run(m.mode)}
                className="inline-flex min-h-11 items-center rounded-full border border-line bg-surface px-3.5 text-body-sm hover:bg-soft disabled:opacity-40 md:min-h-9"
              >
                {m.label}
              </button>
            ))}
          </div>
        </>
      )}
      <p className="rounded-tile bg-soft px-4 py-3 text-small text-muted">
        {commentNote(post.platform)}
      </p>
    </section>
  );
}

/**
 * Copy and open post · Mark as commented · Skip (21a). Without a comment to copy (Blip still writing, or it
 * failed) the first button just opens the post. A post already marked says who did it and can go back to New.
 */
export function PostActions({
  post: p,
  byName,
  comment,
  onStatus,
  onCopied,
  now,
}: {
  post: CommunityPost;
  byName: string | null;
  /** The comment as it is now (edits included); "" = nothing to copy yet. */
  comment: string;
  onStatus: (s: CommunityStatus) => void;
  /** After Copy and open post: whether the clipboard took it. */
  onCopied: (ok: boolean) => void;
  now: Date;
}) {
  const platform = COMMUNITY_PLATFORM_NAME[p.platform];
  function copyAndOpen() {
    // Start copying while the page still has focus, then open the post in the same click (pop-up blockers).
    const copying =
      navigator.clipboard?.writeText(comment) ?? Promise.reject(new Error("no clipboard"));
    window.open(p.url, "_blank", "noopener,noreferrer");
    copying.then(
      () => onCopied(true),
      () => onCopied(false),
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {comment ? (
        <Button icon={<Copy size={16} aria-hidden="true" />} onClick={copyAndOpen} fullWidth>
          Copy and open post
        </Button>
      ) : (
        <a
          href={p.url}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClass("primary", "w-full")}
        >
          <ExternalLink size={16} aria-hidden="true" />
          Open post on {platform}
        </a>
      )}
      {p.status === "new" ? (
        <div className="flex gap-2">
          <Button
            variant="secondary"
            icon={<Check size={16} aria-hidden="true" />}
            onClick={() => onStatus("commented")}
            className="flex-1"
          >
            Mark as commented
          </Button>
          <Button variant="secondary" onClick={() => onStatus("skipped")}>
            Skip
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-small text-muted">
            {p.status === "commented" ? "Commented" : "Skipped"}
            {byName ? ` by ${byName}` : ""}
            {p.status_at ? ` · ${markedAgo(p.status_at, now)}` : ""}
          </p>
          <div className="flex gap-2">
            {p.status === "skipped" && (
              <Button variant="secondary" onClick={() => onStatus("commented")}>
                Mark as commented
              </Button>
            )}
            <Button variant="text" onClick={() => onStatus("new")}>
              Move back to New
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export type TallyRow = {
  key: string;
  name: string;
  initials: string;
  comments: number;
  skipped: number;
};

/**
 * "This week" (21a): comments per person as bars, the total top right, skips underneath; resets Monday.
 * Each row also says its skips to screen readers and on hover (the tally counts both, per person).
 */
export function ThisWeek({ tally, rows }: { tally: WeekTally; rows: TallyRow[] }) {
  const top = Math.max(1, ...rows.map((r) => r.comments));
  return (
    <section aria-labelledby="this-week-title">
      {/* 21a: the total sits on the right edge, in line with the counts under it. */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
        <h2 id="this-week-title" className="text-body-sm font-medium">
          This week
        </h2>
        <p className="text-right text-small whitespace-nowrap text-muted">
          <span className="font-mono text-body-sm text-ink">{tally.comments}</span>{" "}
          {tally.comments === 1 ? "comment" : "comments"}
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 text-small text-muted">
          Nobody has commented yet this week. Mark a post as commented after you reply.
        </p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {rows.map((r) => (
            <li
              key={r.key}
              className="grid grid-cols-[auto_5rem_minmax(0,1fr)_2rem] items-center gap-3"
              title={`${r.name}: ${plural(r.comments, "comment")}, ${r.skipped} skipped`}
            >
              <Avatar initials={r.initials} tone="user" size="sm" />
              <span className="truncate text-body-sm">{r.name}</span>
              <span aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-soft">
                <span
                  className="block h-full rounded-full bg-ink"
                  style={{ width: `${(r.comments / top) * 100}%` }}
                />
              </span>
              <span className="text-right font-mono text-small">
                {r.comments}
                <span className="sr-only">
                  {" "}
                  {r.comments === 1 ? "comment" : "comments"}, {r.skipped} skipped
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-small text-muted">{tally.skipped} skipped · resets Monday</p>
    </section>
  );
}
