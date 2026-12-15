// Review v2, Round E (15 Dec 2026, Figma 23c 7972:2 / 23d 7981:2, tabs 8015:2 / 604 / 1217): the client's page on a
// computer, one post at a time.
//   PostRail   the link's posts as numbered thumbnails with a status dot (hover or focus: title and status)
//   PostStage  the post: title, "Mon 28 Dec · 12 pm ET · Instagram: Carousel · 6 slides", status, Ask for changes /
//              Approve Instagram beside the title and "or approve all 4 platforms at once" under them; platform tabs
//              with status dots; the phones side by side (feed / profile / opened), each with its label. A click on a
//              post drops a pin (a drag draws a box) and opens that phone big (23f); a click anywhere else on a phone
//              opens it too. Notes and the note box are on the right (NotesPanel).
// A profile setup item (23e) keeps its page on a computer / on a phone.
import { Maximize2, Monitor, Smartphone } from "lucide-react";
import { type ReactNode, useState } from "react";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { MediaView } from "../PhoneFrame";
import { PLATFORM_LOGO } from "../PlatformChips";
import { useProfileGrid } from "../grid-context";
import { GridSwitch } from "../GridSwitch";
import { profileLine } from "../profile-rules";
import { previewViews, type PreviewView } from "../review-formats";
import { REVIEW_PLATFORM_NAME, type ReviewPlatform } from "../review-rules";
import { postTitle } from "../review-share";
import { VERSION_STATUS_DOT } from "../version-rules";
import { partImage } from "../profile-rules";
import { type PageView, ProfilePage } from "../views/profile-page";
import { tabLabel } from "./decide-rules";
import { postMeta, TONE_BG, TONE_WORD, toneOf, viewText } from "./page-rules";
import { DecisionButtons, PostPhone, ProfileNoteHint, StatusPill } from "./parts";
import type { PublicPost, PublicVersion } from "./public-api";
import type { PostReviewState } from "./use-post-review";

export function PostRail({
  posts,
  currentId,
  onPick,
}: {
  posts: PublicPost[];
  currentId: string;
  onPick: (id: string) => void;
}) {
  // Polish round (16 Dec 2026): the rail scrolls, so anything outside it is clipped. It pads 12 px on every
  // side (the ring, the number badge and the status dot fit inside), and the hover label is drawn fixed.
  const [tip, setTip] = useState<{ i: number; top: number; left: number } | null>(null);
  const showTip = (i: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setTip({ i, top: r.top + r.height / 2, left: r.right + 12 });
  };
  const tipPost = tip ? posts[tip.i] : null;
  return (
    <nav
      aria-label="Posts"
      data-testid="post-rail"
      onScroll={() => setTip(null)}
      className="-mt-1 flex min-h-0 flex-col overflow-y-auto px-3 py-2"
    >
      <ol className="flex flex-col gap-3.5">
        {posts.map((post, i) => {
          const current = post.id === currentId;
          const cover = (post.own_media?.[post.platforms[0]] ?? post.media)[0];
          const label = `Post ${i + 1}: ${postTitle(post)} · ${TONE_WORD[post.client_status]}`;
          return (
            <li
              key={post.id}
              className="relative"
              onMouseEnter={(e) => showTip(i, e.currentTarget)}
              onMouseLeave={() => setTip(null)}
              onFocus={(e) => showTip(i, e.currentTarget)}
              onBlur={() => setTip(null)}
            >
              <button
                type="button"
                onClick={() => onPick(post.id)}
                aria-label={label}
                aria-current={current || undefined}
                className={`relative block h-16 w-15 rounded-control bg-soft ${
                  current
                    ? "ring-2 ring-ink ring-offset-2 ring-offset-bg"
                    : "hover:ring-2 hover:ring-line-strong"
                }`}
              >
                <span className="block size-full overflow-hidden rounded-control">
                  {cover && cover.type !== "pdf" && (
                    <MediaView media={cover} className="size-full" />
                  )}
                </span>
                <span
                  aria-hidden="true"
                  className="absolute -top-1.5 -left-1.5 inline-flex size-4.5 items-center justify-center rounded-full border border-line bg-surface text-small leading-none"
                >
                  {i + 1}
                </span>
                <span
                  aria-hidden="true"
                  className={`absolute -right-1 -bottom-1 size-2.5 rounded-full border-2 border-bg ${TONE_BG[toneOf(post, current)]}`}
                />
              </button>
            </li>
          );
        })}
      </ol>
      {/* Hover / focus: the title and status (the button's name says the same). */}
      {tip && tipPost && (
        <span
          aria-hidden="true"
          data-testid="rail-tip"
          style={{ top: tip.top, left: tip.left }}
          className="pointer-events-none fixed z-30 w-max max-w-60 -translate-y-1/2 rounded-control bg-ink px-2.5 py-1.5 text-small text-white shadow-lg"
        >
          <span className="block font-medium">{postTitle(tipPost)}</span>
          <span className="text-white/75">{TONE_WORD[tipPost.client_status]}</span>
        </span>
      )}
    </nav>
  );
}

/** 23d: a tab per platform with its status dot (and the status in its accessible name). */
export function PlatformTabs({
  versions,
  value,
  onChange,
  chips = false,
}: {
  versions: PublicVersion[];
  value: ReviewPlatform;
  onChange: (p: ReviewPlatform) => void;
  /** 23j: separate pills that scroll sideways. */
  chips?: boolean;
}) {
  if (chips)
    return (
      <div
        role="radiogroup"
        aria-label="Platform"
        className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 [&::-webkit-scrollbar]:hidden"
      >
        {versions.map((v) => {
          const Logo = PLATFORM_LOGO[v.platform];
          const on = v.platform === value;
          return (
            <button
              key={v.platform}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={tabLabel(v)}
              onClick={() => onChange(v.platform)}
              className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-body-sm font-medium ${
                on ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink"
              }`}
            >
              <Logo size={14} />
              {REVIEW_PLATFORM_NAME[v.platform]}
              <span
                data-testid="tab-status"
                aria-hidden="true"
                className={`size-1.5 rounded-full ${VERSION_STATUS_DOT[v.status]}`}
              />
            </button>
          );
        })}
      </div>
    );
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

/** "① Click a spot, or drag a box, to leave a note". */
export function NoteHint({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-small text-muted">
      <span
        aria-hidden="true"
        className="inline-flex size-4.5 items-center justify-center rounded-full bg-flash text-small leading-none font-semibold text-ink"
      >
        1
      </span>
      {children}
    </p>
  );
}

export function PostStage({
  s,
  post,
  onAsk,
  onOpen,
}: {
  s: PostReviewState;
  post: PublicPost;
  onAsk: () => void;
  /** Open a phone big (23f). */
  onOpen: (view: PreviewView) => void;
}) {
  const profile = post.kind === "profile";
  const grid = useProfileGrid();
  const format = s.shown.formats[s.platform] ?? null;
  const views = previewViews(s.platform, format).map((v) => v.view);
  const noteView = views.find((v) => v !== "profile");
  const [pageView, setPageView] = useState<PageView>("desktop");

  return (
    <section
      aria-labelledby={`title-${post.id}`}
      className="flex min-h-0 min-w-0 flex-col rounded-card border border-line bg-surface px-7 pt-6 pb-5"
    >
      <div className="flex shrink-0 items-start justify-between gap-6">
        <div className="min-w-0">
          <h1 id={`title-${post.id}`} className="text-heading-md">
            {postTitle(post)}
          </h1>
          <p className="mt-1.5 text-body-sm text-muted">
            {profile
              ? `${profileLine(s.platform)} · goes live when you approve`
              : postMeta(s.shown, s.platform, format, s.shown.media)}
          </p>
          <div className="mt-2.5">
            <StatusPill status={post.client_status} />
          </div>
        </div>
        <DecisionButtons s={s} post={post} onAsk={onAsk} />
      </div>

      <div className="mt-5 flex shrink-0 flex-wrap items-center justify-between gap-3">
        {post.platforms.length > 1 && !profile ? (
          <div data-tour="platforms" className="min-w-0">
            <PlatformTabs versions={post.versions} value={s.platform} onChange={s.pickPlatform} />
          </div>
        ) : (
          <span />
        )}
        {profile ? (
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
        ) : (
          s.shown.media.length > 0 && (
            <NoteHint>Click a spot, or drag a box, to leave a note</NoteHint>
          )
        )}
      </div>

      {profile ? (
        <ProfileItem post={post} platform={s.platform} view={pageView} />
      ) : (
        <div
          data-tour="open"
          className="mt-5 grid min-h-0 flex-1 gap-6"
          style={{ gridTemplateColumns: `repeat(${views.length}, minmax(0, 1fr))` }}
        >
          {views.map((view) => {
            const text = viewText(s.platform, format, view);
            const sub = view === "profile" && grid?.pulled ? grid.pulled : text.sub;
            return (
              <div key={view} className="flex min-h-0 min-w-0 flex-col items-center">
                <p className="text-body-sm font-medium">{text.title}</p>
                <p className="text-center text-small text-muted">{sub}</p>
                {view === "profile" && noteView && s.shown.media.length > 0 && (
                  <ProfileNoteHint
                    target={viewText(s.platform, format, noteView).title}
                    onSwitch={() => onOpen(noteView)}
                  />
                )}
                {/* Round F: the switch over the profile; the same room over the others keeps the phones level. */}
                {grid?.afterLabel && (
                  <div className="mt-2 flex h-11 items-center">
                    {view === "profile" && <GridSwitch pulled={false} />}
                  </div>
                )}
                <div
                  data-testid={`stage-${view}`}
                  data-tour={view === noteView ? "phone" : undefined}
                  className="group [container-type:size] relative mt-3 flex min-h-0 w-full flex-1 cursor-zoom-in justify-center [&_figure]:w-[min(100%,18.75rem,calc(100cqh*30/65))]"
                  onClick={(e) => {
                    // The post's own buttons (slides, the pin layer) do their own thing.
                    if ((e.target as Element).closest("button, a, input, textarea")) return;
                    onOpen(view);
                  }}
                >
                  <PostPhone s={s} view={view} drawable onPlaced={() => onOpen(view)} />
                  {view !== "profile" && s.shown.media.length > 0 && (
                    <span
                      aria-hidden="true"
                      data-testid="note-hover-hint"
                      className="pointer-events-none absolute bottom-3 left-1/2 z-30 -translate-x-1/2 rounded-full bg-ink/80 px-3 py-1.5 text-small whitespace-nowrap text-white opacity-0 transition-opacity group-hover:opacity-100 motion-reduce:transition-none"
                    >
                      Click to add a note
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpen(view)}
                    className="absolute top-2 right-2 z-30 inline-flex size-9 items-center justify-center rounded-full bg-ink/70 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    aria-label={`Open “${text.title}” big`}
                  >
                    <Maximize2 size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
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

/** 23e: a profile setup item's page, on a computer or on a phone. */
export function ProfileItem({
  post,
  platform,
  view,
  fitted = true,
}: {
  post: PublicPost;
  platform: ReviewPlatform;
  view: PageView;
  /**
   * Desktop: the phone is fitted to the stage's height. Overnight 1.3: on a phone the page scrolls, there's no
   * height to fit to (100cqh was 0, so the profile drew 0 px wide): the phone takes the width.
   */
  fitted?: boolean;
}) {
  const page = (
    <ProfilePage
      platform={platform}
      banner={partImage(post.media, "banner")}
      avatar={partImage(post.media, "avatar")}
      bio={post.caption}
      view={view}
    />
  );
  return view === "desktop" ? (
    <div className="mt-5 min-h-0 w-full flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-200">{page}</div>
    </div>
  ) : fitted ? (
    <div className="[container-type:size] mt-5 flex min-h-0 w-full flex-1 justify-center [&_figure]:w-[min(100%,18.75rem,calc(100cqh*30/65))]">
      {page}
    </div>
  ) : (
    <div className="mt-5 flex w-full justify-center [&_figure]:w-[min(100%,18.75rem)]">{page}</div>
  );
}
