// Review v2, Round E (15 Dec 2026): pieces of the client's page shared by the desktop card (23c / 23d), the enlarged
// phone (23f) and the phone layout (23j / 23k).
//   PostPhone       one phone kit (feed / profile / opened / full) with this round's pins; the client draws on it
//   DecisionButtons "Ask for changes" / "Approve Instagram" and "or approve all 4 platforms at once"
//   NotesPanel      "Notes · Instagram": this round's notes, earlier rounds folded, and the note box (which also
//                   asks for changes: "What should change on Instagram?")
import { Check, PenLine, SendHorizontal } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../../../components/Button";
import { FeedbackThread } from "../FeedbackThread";
import { PinLayerContext } from "../pin-layer";
import { PlatformView } from "../PlatformViews";
import { captionFor, type PreviewView } from "../review-formats";
import { REVIEW_PLATFORM_NAME } from "../review-rules";
import { shortAgo, STATUS_LABEL, STATUS_PILL } from "../review-share";
import { approveAllLine, approveLabel } from "./decide-rules";
import type { PublicPost } from "./public-api";
import type { PostReviewState } from "./use-post-review";

/** One phone, as the client sees it. `drawable`: a click drops a pin, a drag draws a box (not on the profile). */
export function PostPhone({
  s,
  view,
  drawable,
  onPlaced,
}: {
  s: PostReviewState;
  view: PreviewView;
  drawable: boolean;
  /** A pin or box was just placed on this phone. */
  onPlaced?: () => void;
}) {
  const post = s.shown;
  const format = post.formats[s.platform] ?? null;
  return (
    <PinLayerContext.Provider
      value={{
        pins: s.pins,
        draft: s.draft && s.draft.view === view ? s.draft : null,
        active: s.active,
        onPin: s.setActive,
        onPlace:
          drawable && view !== "profile"
            ? (spot) => {
                s.place(spot, view);
                onPlaced?.();
              }
            : undefined,
        boxes: true,
        slide: s.slide,
        onSlide: s.setSlide,
      }}
    >
      <PlatformView
        platform={s.platform}
        format={format}
        caption={captionFor(s.platform, post.caption, post.captions)}
        media={post.media}
        goesLiveAt={post.goes_live_at}
        poll={post.poll}
        thread={post.thread}
        link={post.link}
        sound={post.sound ?? null}
        view={view}
      />
    </PinLayerContext.Provider>
  );
}

export function StatusPill({ status }: { status: PublicPost["client_status"] }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-small whitespace-nowrap ${STATUS_PILL[status]}`}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {STATUS_LABEL[status]}
    </span>
  );
}

/** The platform's decision on screen: "Approve Instagram", or "Instagram approved" once it is. */
function approveText(s: PostReviewState, post: PublicPost) {
  const profile = post.kind === "profile";
  if (s.version?.status !== "approved") return approveLabel(s.platform, profile);
  return profile || post.platforms.length === 1
    ? "Approved"
    : `${REVIEW_PLATFORM_NAME[s.platform]} approved`;
}

/**
 * 23d (beside the title): Ask for changes, Approve Instagram, and "or approve all 4 platforms at once" under them.
 * 23f / 23j (`stacked`): Approve first, full width, then Ask for changes; the approve-all link goes in `extra`.
 */
export function DecisionButtons({
  s,
  post,
  onAsk,
  stacked = false,
  showAll = true,
}: {
  s: PostReviewState;
  post: PublicPost;
  /** "Ask for changes": open the note box to say what should change. */
  onAsk: () => void;
  stacked?: boolean;
  showAll?: boolean;
}) {
  const approved = s.version?.status === "approved";
  const approve = (
    <Button
      fullWidth={stacked}
      onClick={() => void s.decideAs("approved", s.platform)}
      disabled={s.busy || approved}
      icon={<Check size={16} aria-hidden="true" />}
      className={
        approved ? "disabled:bg-status-approved disabled:text-fresh disabled:opacity-100" : ""
      }
    >
      {approveText(s, post)}
    </Button>
  );
  const ask = (
    <Button
      fullWidth={stacked}
      variant="secondary"
      onClick={onAsk}
      disabled={s.busy}
      icon={<PenLine size={16} aria-hidden="true" />}
    >
      Ask for changes
    </Button>
  );
  if (stacked)
    return (
      <div data-tour="decide" className="flex flex-col gap-2.5">
        {approve}
        {ask}
      </div>
    );
  return (
    <div data-tour="decide" className="flex shrink-0 flex-col items-end gap-2">
      <div className="flex gap-2.5">
        {ask}
        {approve}
      </div>
      {showAll && <ApproveAll s={s} post={post} prefix />}
    </div>
  );
}

/** "or approve all 4 platforms at once" (23d) · "Approve all 4 at once" (23f) · "Approve all 4" (23j). */
export function ApproveAll({
  s,
  post,
  prefix = false,
  short,
}: {
  s: PostReviewState;
  post: PublicPost;
  prefix?: boolean;
  /** A shorter label for tight spots; its accessible name stays the full line. */
  short?: string;
}) {
  const line = post.kind === "profile" ? null : approveAllLine(post.versions, s.platform);
  if (!line) return null;
  const button = (
    <button
      type="button"
      onClick={() => void s.decideAs("approved", "all")}
      disabled={s.busy}
      aria-label={short ? line[0].toUpperCase() + line.slice(1) : undefined}
      className="-my-3 inline-flex min-h-11 items-center text-small text-ink underline underline-offset-2 hover:text-muted-strong disabled:opacity-40 md:min-h-0"
    >
      {short ?? (prefix ? line : line[0].toUpperCase() + line.slice(1))}
    </button>
  );
  return prefix ? <p className="text-small text-muted">or {button}</p> : button;
}

/** " just now" · " 2 h ago" · " on 28 Dec" · "". */
function decidedWhen(iso: string | null) {
  if (!iso) return "";
  const ago = shortAgo(iso);
  if (ago === "now") return " just now";
  return /\d (min|h|d)$/.test(ago) ? ` ${ago} ago` : ` on ${ago}`;
}

/** "Doug approved this version 2 h ago." · "Changed after approval. Have another look." */
function versionNote(s: PostReviewState) {
  const v = s.version;
  if (!v) return null;
  if (v.changed_after_approval && v.status === "to_review")
    return "Changed after approval. Have another look.";
  if (v.status === "to_review" || !v.decided_by_name) return null;
  return v.status === "approved"
    ? `${v.decided_by_name} approved this version${decidedWhen(v.decided_at)}.`
    : `${v.decided_by_name} asked for changes${decidedWhen(v.decided_at)}.`;
}

/**
 * 23d / 23f "Notes · Instagram 2": this round's notes (a click shows the pin), earlier rounds folded, the note box.
 * While `asking`, the box says "What should change on Instagram?" and its button asks for changes.
 */
export function NotesPanel({
  s,
  post,
  asking,
  onAsked,
  footer,
  page = "phone",
  className = "",
}: {
  s: PostReviewState;
  post: PublicPost;
  asking: boolean;
  /** Asking for changes was sent or cancelled. */
  onAsked: () => void;
  footer?: React.ReactNode;
  page?: "desktop" | "phone";
  className?: string;
}) {
  const several = post.platforms.length > 1 && post.kind !== "profile";
  const where = REVIEW_PLATFORM_NAME[s.platform];
  const line = versionNote(s);
  const count = s.notes.filter((c) => !c.parent_id).length;
  return (
    <aside
      aria-label={several ? `Notes on ${where}` : "Notes"}
      className={`flex min-h-0 flex-col rounded-card border border-line bg-surface p-5 ${className}`}
    >
      <h2 className="flex items-baseline gap-2 text-card">
        {several ? `Notes · ${where}` : "Notes on this post"}
        <span className="text-small font-normal text-muted">{count}</span>
      </h2>
      <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
        {line && <p className="mb-3 text-small text-muted">{line}</p>}
        {s.notes.length || s.earlier.length ? (
          <FeedbackThread
            comments={s.notes}
            earlier={s.earlier}
            pins={s.numbers}
            active={s.active}
            many={s.many}
            own={s.own}
            onPick={(c) => {
              s.setSlide(c.slide);
              s.setActive(c.id);
            }}
          />
        ) : (
          !line && (
            <p className="text-small text-muted">
              No notes yet. Click a spot or drag a box on any screen.
            </p>
          )
        )}
      </div>
      <NoteBox s={s} asking={asking} onAsked={onAsked} page={page} />
      {footer}
    </aside>
  );
}

/** The note box at the bottom of the notes (23d), or "What should change on Instagram?" while asking. */
export function NoteBox({
  s,
  asking,
  onAsked,
  page,
}: {
  s: PostReviewState;
  asking: boolean;
  onAsked: () => void;
  page: "desktop" | "phone";
}) {
  const [text, setText] = useState("");
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  const note = text.trim();
  useEffect(() => {
    if (asking) ref.current?.focus();
  }, [asking]);

  const submit = async () => {
    if (!note) return;
    const ok = asking
      ? await s.decideAs("changes", s.platform, note, page)
      : await s.send(note, { page });
    if (ok) {
      setText("");
      if (asking) onAsked();
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="mt-4 flex flex-col gap-2"
    >
      <label htmlFor={id} className={asking ? "text-small font-medium" : "sr-only"}>
        {asking ? `What should change on ${REVIEW_PLATFORM_NAME[s.platform]}?` : "Leave a comment"}
      </label>
      <div className="flex items-end gap-1 rounded-control border border-line bg-surface pl-3.5 focus-within:border-ink">
        <textarea
          id={id}
          ref={ref}
          rows={asking ? 2 : 1}
          value={text}
          maxLength={2000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
            if (e.key === "Escape" && asking) {
              e.stopPropagation();
              onAsked();
            }
          }}
          placeholder={asking ? "Say what to change…" : "Leave a comment…"}
          className="[field-sizing:content] max-h-40 min-h-11 flex-1 resize-none bg-transparent py-3 text-body-sm outline-none placeholder:text-muted"
        />
        {!asking && (
          <button
            type="submit"
            disabled={!note || s.busy}
            aria-label="Send comment"
            className="inline-flex size-11 shrink-0 items-center justify-center text-muted hover:text-ink disabled:opacity-40"
          >
            <SendHorizontal size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {asking && (
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onAsked} disabled={s.busy}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={!note || s.busy}
            icon={<PenLine size={16} aria-hidden="true" />}
          >
            Ask for changes
          </Button>
        </div>
      )}
      {/* For bots only: people never see or fill this in. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Website
          <input
            tabIndex={-1}
            autoComplete="off"
            name="website"
            value={s.website}
            onChange={(e) => s.setWebsite(e.target.value)}
          />
        </label>
      </div>
    </form>
  );
}

/**
 * Polish round (16 Dec 2026): on the profile view, where notes can't go, a line saying where they do and a
 * button that switches to that view. `dark`: on the gallery's dark backdrop.
 */
export function ProfileNoteHint({
  target,
  onSwitch,
  dark = false,
  className = "",
}: {
  /** The view the button switches to, e.g. "In the feed". */
  target: string;
  onSwitch: () => void;
  dark?: boolean;
  className?: string;
}) {
  return (
    <p
      data-testid="profile-note-hint"
      className={`flex flex-wrap items-center justify-center gap-x-1.5 text-center text-small ${
        dark ? "text-white/85" : "text-muted-strong"
      } ${className}`}
    >
      Notes go on the feed or opened view.
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSwitch();
        }}
        className={`-my-2 inline-flex min-h-11 items-center font-medium underline underline-offset-2 md:min-h-8 ${
          dark ? "text-white" : "text-ink"
        }`}
      >
        Go to “{target}”
      </button>
    </p>
  );
}
