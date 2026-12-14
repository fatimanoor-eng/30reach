// One post on the client's review link (22a / 22b / 22c): the post (Post / On a phone / Profile grid, per
// platform), its Feedback thread, a comment box (a click on the media pins the comment there), and
// "Approve this post" / "Ask for changes" (which needs a comment saying what).
//   wide    desktop (22a / 22c): the post in the middle column, Feedback on the right
//   narrow  phone and tablet (22b): the post, then its comments and buttons under it, one post after another
import { Check, Grid3x3, PenLine, SendHorizontal, Smartphone, Square, X } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { Button } from "../../../components/Button";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { useToast } from "../../../components/toast-context";
import { FeedbackThread } from "../FeedbackThread";
import type { PreviewMedia } from "../identity";
import type { MediaPin, PinSpot } from "../PinnedMedia";
import { PLATFORM_LOGO } from "../PlatformChips";
import { PlatformView } from "../PlatformViews";
import { captionFor } from "../review-formats";
import { REVIEW_PLATFORM_NAME, type ReviewPlatform } from "../review-rules";
import {
  pinNumbers,
  postTitle,
  shortAgo,
  STATUS_LABEL,
  STATUS_PILL,
  weekdayDay,
} from "../review-share";
import { slidesOf } from "../views/shape";
import { PostCard } from "./PostCard";
import { type PublicPost, useComment, useDecide } from "./public-api";

type View = "post" | "phone" | "grid";
const GRID_PLATFORMS: ReviewPlatform[] = ["instagram", "tiktok"];

export function PostReview({
  post,
  others,
  token,
  layout,
  requireName,
  onDecided,
}: {
  post: PublicPost;
  /** The other posts' covers on this link (the profile grid). */
  others: PreviewMedia[];
  token: string;
  layout: "wide" | "narrow";
  /** Runs `then` with the client's name, asking for it first if we don't have it. */
  requireName: (then: (name: string) => void) => void;
  onDecided: (post: PublicPost, decision: "approved" | "changes") => void;
}) {
  const toast = useToast();
  const comment = useComment(token);
  const decide = useDecide(token);
  const [picked, setPicked] = useState<ReviewPlatform | null>(null);
  const platform = picked && post.platforms.includes(picked) ? picked : post.platforms[0];
  // Round B1: a version with its own media shows it on its tab.
  const shown: PublicPost = { ...post, media: post.own_media?.[platform] ?? post.media };
  const [chosenView, setView] = useState<View>("phone");
  const view: View =
    layout === "narrow"
      ? "post"
      : chosenView === "grid" && !GRID_PLATFORMS.includes(platform)
        ? "post"
        : chosenView;
  const [slide, setSlide] = useState(0);
  const pickPlatform = (p: ReviewPlatform) => {
    setPicked(p);
    setSlide(0);
  };
  const [draft, setDraft] = useState<PinSpot | null>(null);
  const [text, setText] = useState("");
  const [website, setWebsite] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const boxId = useId();
  const hintId = useId();

  const numbers = pinNumbers(post.comments);
  const pins: MediaPin[] = post.comments
    .filter((c) => !c.resolved_at && c.pin_x != null && c.pin_y != null)
    .map((c) => ({ id: c.id, n: numbers.get(c.id)!, slide: c.slide, x: c.pin_x!, y: c.pin_y! }));
  const many = slidesOf(shown.media).length > 1;
  const busy = comment.isPending || decide.isPending;
  const note = text.trim();
  const showError = (e: unknown) =>
    toast.show({
      title: e instanceof Error ? e.message : "Couldn’t send it. Try again.",
      pose: "error",
    });

  const focusBox = () =>
    requestAnimationFrame(() => document.getElementById(boxId)?.focus({ preventScroll: true }));
  const place = (spot: PinSpot) => {
    setDraft(spot);
    setActive(null);
    focusBox();
  };
  const reset = () => {
    setText("");
    setDraft(null);
  };

  const send = () => {
    if (!note || busy) return;
    requireName((name) =>
      comment.mutate(
        { postId: post.id, name, body: note, spot: draft, website },
        { onSuccess: reset, onError: showError },
      ),
    );
  };
  const decideAs = (decision: "approved" | "changes") => {
    if (busy || (decision === "changes" && !note)) return;
    requireName((name) =>
      decide.mutate(
        { postId: post.id, name, decision, note, spot: note ? draft : null, website },
        {
          onSuccess: () => {
            reset();
            onDecided(post, decision);
          },
          onError: showError,
        },
      ),
    );
  };

  const card = (
    <PostCard
      post={shown}
      platform={platform}
      slide={slide}
      onSlide={(s) => {
        setSlide(s);
        setActive(null);
      }}
      pins={pins}
      draft={draft}
      onPlace={place}
      active={active}
      onPin={setActive}
    />
  );

  const status = <StatusNote post={post} />;

  const thread = (
    <FeedbackThread
      comments={post.comments}
      pins={numbers}
      active={active}
      many={many}
      onPick={(c) => {
        setView("post");
        setSlide(c.slide);
        setActive(c.id);
      }}
    />
  );

  const box = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      className="flex flex-col gap-2"
    >
      {draft && (
        <p className="flex items-center gap-2 text-small text-muted-strong">
          <span className="inline-flex size-5 items-center justify-center rounded-full border-2 border-dashed border-ink bg-flash text-small">
            +
          </span>
          Pinned
          {many
            ? ` on ${shown.media[0]?.type === "pdf" ? "page" : "slide"} ${draft.slide + 1}`
            : " on the post"}
          <button
            type="button"
            onClick={() => setDraft(null)}
            aria-label="Remove the pin"
            className="-my-3 ml-auto inline-flex size-11 items-center justify-center text-muted hover:text-ink md:size-8"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </p>
      )}
      <div className="flex items-end gap-1 rounded-control border border-line bg-surface pl-3.5 focus-within:border-ink">
        <label htmlFor={boxId} className="sr-only">
          Leave a comment
        </label>
        <textarea
          id={boxId}
          rows={1}
          value={text}
          maxLength={2000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="Leave a comment…"
          className="[field-sizing:content] max-h-40 min-h-11 flex-1 resize-none bg-transparent py-3 text-body-sm outline-none placeholder:text-muted"
        />
        <button
          type="submit"
          disabled={!note || busy}
          aria-label="Send comment"
          className="inline-flex size-11 shrink-0 items-center justify-center text-muted hover:text-ink disabled:opacity-40"
        >
          <SendHorizontal size={16} aria-hidden="true" />
        </button>
      </div>
      {/* For bots only: people never see or fill this in. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Website
          <input
            tabIndex={-1}
            autoComplete="off"
            name="website"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </label>
      </div>
    </form>
  );

  const approved = post.client_status === "approved";
  const buttons = (
    <div className={layout === "wide" ? "flex flex-col gap-2" : "grid grid-cols-2 gap-2.5"}>
      <Button
        fullWidth
        onClick={() => decideAs("approved")}
        disabled={busy || approved}
        icon={<Check size={16} aria-hidden="true" />}
        className={layout === "narrow" ? "order-2" : undefined}
      >
        {approved ? "Approved" : layout === "wide" ? "Approve this post" : "Approve"}
      </Button>
      <Button
        fullWidth
        variant="secondary"
        onClick={() => decideAs("changes")}
        disabled={busy || !note}
        aria-describedby={!note ? hintId : undefined}
        icon={<PenLine size={16} aria-hidden="true" />}
        className={layout === "narrow" ? "order-1" : undefined}
      >
        Ask for changes
      </Button>
      {!note && (
        <p id={hintId} className="order-3 col-span-2 text-small text-muted">
          To ask for changes, write what should change first.
        </p>
      )}
    </div>
  );

  if (layout === "narrow") {
    const open = post.comments.filter((c) => !c.resolved_at).length;
    return (
      <section
        id={`post-${post.id}`}
        aria-label={postTitle(post)}
        className="flex scroll-mt-4 flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 truncate text-body-sm font-medium">
            {post.goes_live_at ? `${weekdayDay(post.goes_live_at)} · ` : ""}
            {postTitle(post)}
          </p>
          <StatusPill status={post.client_status} />
        </div>
        {post.platforms.length > 1 && (
          <PlatformTabs platforms={post.platforms} value={platform} onChange={pickPlatform} />
        )}
        {card}
        <p className="text-small text-muted">
          {open > 0 && `${open} ${open === 1 ? "comment" : "comments"} · `}
          {shown.media.length ? "Tap the post to leave a note on it" : "Leave a note below"}
        </p>
        {status}
        {post.comments.length > 0 && thread}
        {box}
        {buttons}
      </section>
    );
  }

  return (
    // Fills the height it's given (the page doesn't scroll on desktop): the phone scales down to fit, the
    // post card and Feedback scroll inside themselves.
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_21.25rem] gap-7">
      <section
        aria-label={postTitle(post)}
        className="flex min-h-0 min-w-0 flex-col items-center gap-4"
      >
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-2">
          {post.platforms.length > 1 && (
            <PlatformTabs platforms={post.platforms} value={platform} onChange={pickPlatform} />
          )}
          <SegmentedControl
            label="View"
            value={view}
            onChange={setView}
            options={[
              { value: "post", label: <ViewLabel icon={<Square size={14} />}>Post</ViewLabel> },
              {
                value: "phone",
                label: <ViewLabel icon={<Smartphone size={14} />}>On a phone</ViewLabel>,
              },
              {
                value: "grid",
                label: <ViewLabel icon={<Grid3x3 size={14} />}>Profile grid</ViewLabel>,
                disabled: !GRID_PLATFORMS.includes(platform),
                tooltip: GRID_PLATFORMS.includes(platform)
                  ? undefined
                  : "Profile grid is for Instagram and TikTok.",
              },
            ]}
          />
        </div>
        {view === "post" ? (
          <div className="min-h-0 w-full flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-110">{card}</div>
          </div>
        ) : (
          <Phones post={shown} platform={platform} others={others} view={view} />
        )}
        <p className="shrink-0 text-center text-small text-muted">
          {view === "post"
            ? shown.media.length
              ? "Click anywhere on the post to leave a note there."
              : "Leave a note in Feedback."
            : view === "phone"
              ? "The post in a real feed."
              : "How this link’s posts look on the profile."}
        </p>
      </section>

      <aside
        aria-label="Feedback"
        className="flex max-h-full min-h-0 flex-col gap-4 self-start overflow-y-auto rounded-card border border-line bg-surface p-5"
      >
        <h2 className="text-card">Feedback</h2>
        {status}
        {thread}
        {box}
        <hr className="border-line" />
        {buttons}
      </aside>
    </div>
  );
}

function ViewLabel({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden="true">{icon}</span>
      {children}
    </span>
  );
}

function PlatformTabs({
  platforms,
  value,
  onChange,
}: {
  platforms: ReviewPlatform[];
  value: ReviewPlatform;
  onChange: (p: ReviewPlatform) => void;
}) {
  return (
    <SegmentedControl
      label="Platform"
      value={value}
      onChange={onChange}
      className="max-w-full overflow-x-auto"
      options={platforms.map((p) => {
        const Logo = PLATFORM_LOGO[p];
        return {
          value: p,
          label: (
            <span className="flex items-center gap-1.5">
              <Logo size={14} />
              {REVIEW_PLATFORM_NAME[p]}
            </span>
          ),
        };
      })}
    />
  );
}

/** "On a phone" (the post in the feed; Stories and Reels full screen) or "Profile grid": one phone either
 * way, as tall as the space allows (keeping its shape, at most 300 px wide). */
function Phones({
  post,
  platform,
  others,
  view,
}: {
  post: PublicPost;
  platform: ReviewPlatform;
  others: PreviewMedia[];
  view: "phone" | "grid";
}) {
  const format = post.formats[platform] ?? null;
  return (
    <div className="[container-type:size] flex min-h-0 w-full flex-1 justify-center [&_figure]:w-[min(100%,18.75rem,calc(100cqh*30/73))]">
      <PlatformView
        platform={platform}
        format={format}
        caption={captionFor(platform, post.caption, post.captions)}
        media={post.media}
        others={others}
        goesLiveAt={post.goes_live_at}
        poll={post.poll}
        thread={post.thread}
        link={post.link}
        view={view === "grid" ? "grid" : format === "story" || format === "reel" ? "full" : "feed"}
      />
    </div>
  );
}

export function StatusPill({ status }: { status: PublicPost["client_status"] }) {
  return (
    <span
      className={`shrink-0 rounded-full px-2.5 py-0.5 text-small whitespace-nowrap ${STATUS_PILL[status]}`}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

/** Who decided and when; "Changed after approval" when the team edited an approved post. */
function StatusNote({ post }: { post: PublicPost }) {
  if (post.changed_after_approval && post.client_status === "waiting")
    return (
      <p className="rounded-control bg-tint-you px-3 py-2 text-small text-ink">
        Changed after approval. Have another look.
      </p>
    );
  if (post.client_status === "waiting" || !post.decided_by_name) return null;
  return (
    <p className={`rounded-control px-3 py-2 text-small ${STATUS_PILL[post.client_status]}`}>
      {post.client_status === "approved" ? "Approved" : "Changes asked"} by {post.decided_by_name}
      {post.decided_at ? ` · ${shortAgo(post.decided_at)}` : ""}
    </p>
  );
}
