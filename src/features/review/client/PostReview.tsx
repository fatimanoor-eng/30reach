// One post on the client's review link (22a / 22b / 22c): the post (Post / On a phone / Profile grid, per
// platform), its Feedback thread, a comment box (a click on the media pins the comment there), and the decision.
//   wide    desktop (22a / 22c): the post in the middle column, Feedback on the right
//   narrow  phone and tablet (22b): the post, then its comments and buttons under it, one post after another
// Round B2 (14 Dec 2026, Figma 23d / 23e):
//   - a post is decided per platform: each tab has a status dot, "Approve Instagram" and "Ask for changes" are
//     about the tab on screen, "or approve all 4 platforms at once" approves the rest (approving only). Then the
//     post's next platform still to review, else the next post.
//   - notes and pins belong to the tab they were left on (older notes show on every tab).
//   - a profile setup item shows the platform's page (on a computer / on a phone) and "Approve the banner".
// Round C (15 Dec 2026): a drag on the media draws a box (mouse, pen, and fingers from tablet width up; a tap on a
// phone is a pin); each note says its platform, view, slide and pin or box. The notes of this round are the thread;
// earlier rounds' notes sit under it, collapsed and read-only. Replies from the team show under their note.
// Round D (15 Dec 2026, phone kits): "Profile" on every platform (not for Stories); "On a phone" and "Profile" use the
// new phones. The pins show on the phone too (read-only: the client still leaves notes on the Post view).
import {
  Check,
  Monitor,
  PenLine,
  Plus,
  SendHorizontal,
  Smartphone,
  Square,
  SquareUser,
  X,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { Button } from "../../../components/Button";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { useToast } from "../../../components/toast-context";
import { FeedbackThread } from "../FeedbackThread";
import type { PreviewMedia } from "../identity";
import { type MediaPin, PinLayerContext } from "../pin-layer";
import type { PinSpot } from "../PinnedMedia";
import { PLATFORM_LOGO } from "../PlatformChips";
import { PlatformView } from "../PlatformViews";
import { profileLine } from "../profile-rules";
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
import { VERSION_STATUS_DOT } from "../version-rules";
import { type PageView, ProfilePage } from "../views/profile-page";
import { slidesOf } from "../views/shape";
import { approveAllLine, approveLabel, type NextStep, tabLabel } from "./decide-rules";
import { PostCard } from "./PostCard";
import { type PublicPost, type PublicVersion, useComment, useDecide } from "./public-api";
import type { NoteView } from "../review-api";

type View = "post" | "phone" | "profile";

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
  /** A decision is in: the page says so and says where to go (this post's next platform, or another post). */
  onDecided: (
    post: PublicPost,
    decided: ReviewPlatform | "all",
    decision: "approved" | "changes",
  ) => NextStep;
}) {
  const toast = useToast();
  const comment = useComment(token);
  const decide = useDecide(token);
  const profile = post.kind === "profile";
  const [picked, setPicked] = useState<ReviewPlatform | null>(null);
  const platform = picked && post.platforms.includes(picked) ? picked : post.platforms[0];
  const version = post.versions.find((v) => v.platform === platform) ?? null;
  // Round B1: a version with its own media shows it on its tab.
  const shown: PublicPost = { ...post, media: post.own_media?.[platform] ?? post.media };
  const [chosenView, setView] = useState<View>("phone");
  // Stories aren't on the profile.
  const noProfile = (post.formats[platform] ?? null) === "story";
  const view: View =
    layout === "narrow" ? "post" : chosenView === "profile" && noProfile ? "phone" : chosenView;
  const [pageView, setPageView] = useState<PageView>("desktop");
  const [slide, setSlide] = useState(0);
  const pickPlatform = (p: ReviewPlatform) => {
    setPicked(p);
    setSlide(0);
    setDraft(null);
  };
  const [draft, setDraft] = useState<PinSpot | null>(null);
  const [text, setText] = useState("");
  const [website, setWebsite] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const boxId = useId();
  const hintId = useId();

  // Notes left on another tab stay there (older ones, with no platform, show on every tab). This round's notes are
  // the thread and the pins; earlier rounds' are read-only.
  const tabNotes = post.comments.filter((c) => !c.platform || c.platform === platform);
  const onThisTab = tabNotes.filter((c) => c.current !== false);
  const earlier = tabNotes.filter((c) => c.current === false);
  const numbers = pinNumbers(onThisTab.filter((c) => !c.parent_id));
  const pins: MediaPin[] = onThisTab
    .filter((c) => !c.parent_id && !c.resolved_at && c.pin_x != null && c.pin_y != null)
    .map((c) => ({
      id: c.id,
      n: numbers.get(c.id)!,
      slide: c.slide,
      x: c.pin_x!,
      y: c.pin_y!,
      w: c.box_w,
      h: c.box_h,
    }));
  const noteView: NoteView = profile
    ? pageView === "desktop"
      ? "page_desktop"
      : "page_phone"
    : "post";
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
        { postId: post.id, name, body: note, spot: draft, platform, view: noteView, website },
        { onSuccess: reset, onError: showError },
      ),
    );
  };
  const decideAs = (decision: "approved" | "changes", target: ReviewPlatform | "all") => {
    if (busy || (decision === "changes" && !note)) return;
    requireName((name) =>
      decide.mutate(
        {
          post,
          name,
          decision,
          platform: target,
          note: decision === "changes" ? note : "",
          spot: decision === "changes" && note ? draft : null,
          view: noteView,
          website,
        },
        {
          onSuccess: () => {
            if (decision === "changes") reset();
            const next = onDecided(post, target, decision);
            if (next?.to === "platform") pickPlatform(next.platform);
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

  const status = <StatusNote version={version} />;

  const thread = (
    <FeedbackThread
      comments={onThisTab}
      earlier={earlier}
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
          <span className="inline-flex size-5 items-center justify-center rounded-full border-2 border-dashed border-ink bg-flash">
            <Plus size={12} aria-hidden="true" />
          </span>
          {draft.w != null ? "Box" : "Pinned"}
          {many
            ? ` on ${shown.media[0]?.type === "pdf" ? "page" : "slide"} ${draft.slide + 1}`
            : " on the post"}
          <button
            type="button"
            onClick={() => setDraft(null)}
            aria-label={draft.w != null ? "Remove the box" : "Remove the pin"}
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

  const approved = version?.status === "approved";
  const allLine = profile ? null : approveAllLine(post.versions, platform);
  const buttons = (
    <div className="flex flex-col gap-2">
      <div className={layout === "wide" ? "flex flex-col gap-2" : "grid grid-cols-2 gap-2.5"}>
        <Button
          fullWidth
          onClick={() => decideAs("approved", platform)}
          disabled={busy || approved}
          icon={<Check size={16} aria-hidden="true" />}
          className={layout === "narrow" ? "order-2" : undefined}
        >
          {approved
            ? profile || post.platforms.length === 1
              ? "Approved"
              : `${REVIEW_PLATFORM_NAME[platform]} approved`
            : approveLabel(platform, profile ? post.profile_part : null)}
        </Button>
        <Button
          fullWidth
          variant="secondary"
          onClick={() => decideAs("changes", platform)}
          disabled={busy || !note}
          aria-describedby={!note ? hintId : undefined}
          icon={<PenLine size={16} aria-hidden="true" />}
          className={layout === "narrow" ? "order-1" : undefined}
        >
          Ask for changes
        </Button>
      </div>
      {allLine && (
        <p className="text-center text-small text-muted">
          or{" "}
          <button
            type="button"
            onClick={() => decideAs("approved", "all")}
            disabled={busy}
            className="-my-3 inline-flex min-h-11 items-center underline underline-offset-2 hover:text-ink disabled:opacity-40 md:min-h-0"
          >
            {allLine}
          </button>
        </p>
      )}
      {!note && (
        <p id={hintId} className="text-small text-muted">
          {post.platforms.length > 1 && !profile
            ? `To ask for changes on ${REVIEW_PLATFORM_NAME[platform]}, write what should change first.`
            : "To ask for changes, write what should change first."}
        </p>
      )}
    </div>
  );

  const tabs = post.platforms.length > 1 && !profile && (
    <PlatformTabs versions={post.versions} value={platform} onChange={pickPlatform} />
  );

  const page = (v: PageView) =>
    post.profile_part ? (
      <ProfilePage
        platform={platform}
        part={post.profile_part}
        image={post.media[0] ?? null}
        bio={post.caption}
        view={v}
      />
    ) : null;

  if (layout === "narrow") {
    const open = onThisTab.filter((c) => !c.resolved_at).length;
    return (
      <section
        id={`post-${post.id}`}
        aria-label={postTitle(post)}
        className="flex scroll-mt-4 flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 truncate text-body-sm font-medium">
            {profile
              ? "Profile setup · "
              : post.goes_live_at
                ? `${weekdayDay(post.goes_live_at)} · `
                : ""}
            {postTitle(post)}
          </p>
          <StatusPill status={post.client_status} />
        </div>
        {tabs}
        {profile ? page("phone") : card}
        <p className="text-small text-muted">
          {open > 0 && `${open} ${open === 1 ? "comment" : "comments"} · `}
          {profile
            ? "Goes live when you approve. Leave a note below"
            : shown.media.length
              ? "Tap the post to leave a note on it"
              : "Leave a note below"}
        </p>
        {status}
        {(onThisTab.length > 0 || earlier.length > 0) && thread}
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
        {profile ? (
          <>
            <div className="flex w-full shrink-0 flex-wrap items-center justify-between gap-2">
              <p className="text-small text-muted">
                {profileLine(platform)} · goes live when you approve
              </p>
              <SegmentedControl
                label="Page view"
                value={pageView}
                onChange={setPageView}
                options={[
                  {
                    value: "desktop",
                    label: <ViewLabel icon={<Monitor size={14} />}>Desktop</ViewLabel>,
                  },
                  {
                    value: "phone",
                    label: <ViewLabel icon={<Smartphone size={14} />}>Phone</ViewLabel>,
                  },
                ]}
              />
            </div>
            {pageView === "desktop" ? (
              <div className="min-h-0 w-full flex-1 overflow-y-auto">
                <div className="mx-auto w-full max-w-200">{page("desktop")}</div>
              </div>
            ) : (
              <div className="[container-type:size] flex min-h-0 w-full flex-1 justify-center [&_figure]:w-[min(100%,18.75rem,calc(100cqh*30/65))]">
                {page("phone")}
              </div>
            )}
            <p className="shrink-0 text-center text-small text-muted">
              How your page will look. Leave a note in Feedback.
            </p>
          </>
        ) : (
          <>
            <div className="flex shrink-0 flex-wrap items-center justify-center gap-2">
              {tabs}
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
                    value: "profile",
                    label: <ViewLabel icon={<SquareUser size={14} />}>Profile</ViewLabel>,
                    disabled: noProfile,
                    tooltip: noProfile ? "Stories don’t show on the profile." : undefined,
                  },
                ]}
              />
            </div>
            {view === "post" ? (
              <div className="min-h-0 w-full flex-1 overflow-y-auto">
                <div className="mx-auto w-full max-w-110">{card}</div>
              </div>
            ) : (
              <PinLayerContext.Provider
                value={{
                  pins,
                  draft: null,
                  active,
                  onPin: setActive,
                  boxes: false,
                  slide,
                  onSlide: (s) => {
                    setSlide(s);
                    setActive(null);
                  },
                }}
              >
                <Phones post={shown} platform={platform} others={others} view={view} />
              </PinLayerContext.Provider>
            )}
            <p className="shrink-0 text-center text-small text-muted">
              {view === "post"
                ? shown.media.length
                  ? "Click anywhere on the post to leave a note there."
                  : "Leave a note in Feedback."
                : view === "phone"
                  ? "The post in a real feed."
                  : "This post on your profile, with this link’s other posts."}
            </p>
          </>
        )}
      </section>

      <aside
        aria-label="Feedback"
        className="flex max-h-full min-h-0 flex-col gap-4 self-start overflow-y-auto rounded-card border border-line bg-surface p-5"
      >
        <h2 className="text-card">
          Feedback
          {post.platforms.length > 1 && !profile && (
            <span className="text-muted"> · {REVIEW_PLATFORM_NAME[platform]}</span>
          )}
        </h2>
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

/** 23d: a tab per platform with its status dot (and the status in its accessible name). */
function PlatformTabs({
  versions,
  value,
  onChange,
}: {
  versions: PublicVersion[];
  value: ReviewPlatform;
  onChange: (p: ReviewPlatform) => void;
}) {
  return (
    <SegmentedControl
      label="Platform"
      value={value}
      onChange={onChange}
      className="max-w-full overflow-x-auto"
      options={versions.map((v) => {
        const Logo = PLATFORM_LOGO[v.platform];
        return {
          value: v.platform,
          ariaLabel: tabLabel(v),
          label: (
            <span className="flex items-center gap-1.5">
              <Logo size={14} />
              {REVIEW_PLATFORM_NAME[v.platform]}
              <span
                data-testid="tab-status"
                aria-hidden="true"
                className={`size-1.5 rounded-full ${VERSION_STATUS_DOT[v.status]}`}
              />
            </span>
          ),
        };
      })}
    />
  );
}

/** "On a phone" (the post in the feed; Stories and Reels full screen) or "Profile": one phone either way, as
 * tall as the space allows (keeping its shape, at most 300 px wide). */
function Phones({
  post,
  platform,
  others,
  view,
}: {
  post: PublicPost;
  platform: ReviewPlatform;
  others: PreviewMedia[];
  view: "phone" | "profile";
}) {
  const format = post.formats[platform] ?? null;
  return (
    <div className="[container-type:size] flex min-h-0 w-full flex-1 justify-center [&_figure]:w-[min(100%,18.75rem,calc(100cqh*30/65))]">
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
        view={
          view === "profile" ? "profile" : format === "story" || format === "reel" ? "full" : "feed"
        }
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

/** This platform's decision: who and when; "Changed after approval" when the team edited it after. */
function StatusNote({ version }: { version: PublicVersion | null }) {
  if (!version) return null;
  if (version.changed_after_approval && version.status === "to_review")
    return (
      <p className="rounded-control bg-tint-you px-3 py-2 text-small text-ink">
        Changed after approval. Have another look.
      </p>
    );
  if (version.status === "to_review" || !version.decided_by_name) return null;
  const pill = STATUS_PILL[version.status];
  return (
    <p className={`rounded-control px-3 py-2 text-small ${pill}`}>
      {version.status === "approved" ? "Approved" : "Changes asked"} by {version.decided_by_name}
      {version.decided_at ? ` · ${shortAgo(version.decided_at)}` : ""}
    </p>
  );
}
