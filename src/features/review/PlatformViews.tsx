// What the post looks like on each platform (22d, 22e), inside the phone. Built from the real photos and
// video; nothing is drawn as an image. Text we don't have (follower counts, other accounts) is grey bars.
//   Instagram  feed (4:5, "1/6", dots, caption cut at ~125 with "… more"), profile grid (3 × 3:4 tiles: this
//              post, then the link's other posts, then grey), opened ("Posts", full caption, blue hashtags)
//   Facebook   feed card ("… See more" after ~3 lines), opened shows all
//   X          post card, images in X's 1–4 grid, the part over 280 in red
//   LinkedIn   "…see more" after ~3 lines, opened shows all
//   TikTok     full-screen 9:16 video, caption bottom left, icons on the right; profile grid of 3:4 tiles
import {
  BarChart2,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Globe,
  Grid3x3,
  Heart,
  Home,
  MessageCircle,
  MoreHorizontal,
  Play,
  Plus,
  Repeat2,
  Search,
  Send,
  Share,
  SquarePlay,
  SquareUser,
  ThumbsUp,
  User,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { FacebookIcon, LinkedInIcon, XIcon } from "../../components/icons/BrandIcons";
import { type Identity, type PreviewMedia, useIdentity } from "./identity";
import { BrandAvatar, MediaView, PhoneFrame, Placeholder } from "./PhoneFrame";
import {
  CAPTION_LIMIT,
  captionParts,
  etDay,
  feedCut,
  gridTiles,
  goesLiveLabel,
  type ReviewPlatform,
  splitAtLimit,
  xGrid,
} from "./review-rules";

export type PreviewView = "feed" | "grid" | "opened";

export type ViewProps = {
  caption: string;
  media: PreviewMedia[];
  /** The other posts in the same review link (their covers), for the profile grid. */
  others: PreviewMedia[];
  goesLiveAt: string | null;
};

const NO_CAPTION = "No caption yet.";

export function PlatformView({
  platform,
  view,
  ...props
}: ViewProps & { platform: ReviewPlatform; view: PreviewView }) {
  switch (platform) {
    case "instagram":
      return view === "grid" ? (
        <InstagramGrid {...props} />
      ) : (
        <InstagramPost {...props} opened={view === "opened"} />
      );
    case "tiktok":
      return view === "grid" ? (
        <TikTokGrid {...props} />
      ) : (
        <TikTokPost {...props} opened={view === "opened"} />
      );
    case "facebook":
      return <FacebookPost {...props} opened={view === "opened"} />;
    case "x":
      return <XPost {...props} opened={view === "opened"} />;
    case "linkedin":
      return <LinkedInPost {...props} opened={view === "opened"} />;
  }
}

// ───────────────────────────────────────────── shared

/** Caption text; hashtags in blue when `tags`. */
function Rich({ text, tags = true }: { text: string; tags?: boolean }) {
  if (!tags) return <>{text}</>;
  return (
    <>
      {captionParts(text).map((p, i) =>
        p.tag ? (
          <span key={i} className="text-blue">
            {p.text}
          </span>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

/** A carousel: swipe, or the arrows; "1/6" in the corner. */
function Carousel({
  media,
  at,
  onSlide,
  className,
}: {
  media: PreviewMedia[];
  at: number;
  onSlide: (i: number) => void;
  className: string;
}) {
  const [startX, setStartX] = useState<number | null>(null);
  const last = Math.max(0, media.length - 1);
  return (
    <div
      className={`relative touch-pan-y overflow-hidden bg-soft ${className}`}
      onPointerDown={(e) => setStartX(e.clientX)}
      onPointerUp={(e) => {
        if (startX == null) return;
        const dx = e.clientX - startX;
        setStartX(null);
        if (dx < -40) onSlide(Math.min(last, at + 1));
        else if (dx > 40) onSlide(Math.max(0, at - 1));
      }}
    >
      <MediaView media={media[at]} className="size-full" />
      {last > 0 && (
        <>
          <span className="absolute top-2.5 right-2.5 rounded-full bg-ink/70 px-2 py-0.5 text-small text-white">
            {at + 1}/{last + 1}
          </span>
          <SlideButton dir="prev" disabled={at === 0} onClick={() => onSlide(at - 1)} />
          <SlideButton dir="next" disabled={at === last} onClick={() => onSlide(at + 1)} />
        </>
      )}
    </div>
  );
}

function SlideButton({
  dir,
  disabled,
  onClick,
}: {
  dir: "prev" | "next";
  disabled: boolean;
  onClick: () => void;
}) {
  const Icon = dir === "prev" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      aria-label={dir === "prev" ? "Previous slide" : "Next slide"}
      disabled={disabled}
      onClick={onClick}
      className={`absolute top-1/2 ${dir === "prev" ? "left-1" : "right-1"} inline-flex size-11 -translate-y-1/2 items-center justify-center disabled:hidden`}
    >
      <span className="inline-flex size-7 items-center justify-center rounded-full bg-surface/90 text-ink shadow-sm">
        <Icon size={16} aria-hidden="true" />
      </span>
    </button>
  );
}

function Dots({ count, at }: { count: number; at: number }) {
  // An empty cell keeps the bookmark on the right in Instagram's 3-column action row.
  if (count < 2) return <span aria-hidden="true" />;
  return (
    <span aria-hidden="true" className="flex gap-1">
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={`size-1.5 rounded-full ${i === at ? "bg-blue" : "bg-line-strong"}`}
        />
      ))}
    </span>
  );
}

function NavBar({ dark = false, children }: { dark?: boolean; children: ReactNode }) {
  return (
    <div
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-around border-t px-2 pt-2.5 pb-4 ${
        dark ? "border-sidebar-line bg-ink text-white" : "border-line bg-surface text-ink"
      }`}
    >
      {children}
    </div>
  );
}

const IgNav = () => (
  <NavBar>
    <Home size={20} />
    <Search size={20} />
    <Plus size={20} />
    <SquarePlay size={20} />
    <User size={20} />
  </NavBar>
);

/** Shape for a single photo or video in a text-first card: its own ratio, kept between 4:5 and 1.91:1. */
function singleAspect(m: PreviewMedia | undefined) {
  const r = m?.width && m.height ? m.width / m.height : 1;
  return { aspectRatio: String(Math.min(1.91, Math.max(0.8, r))) };
}

/** Facebook / LinkedIn: one photo full width; more: the first on top, up to three under it, "+N" on the last. */
function MediaStack({ media }: { media: PreviewMedia[] }) {
  if (!media.length) return null;
  if (media.length === 1)
    return (
      <div className="overflow-hidden bg-soft" style={singleAspect(media[0])}>
        <MediaView media={media[0]} className="size-full" />
      </div>
    );
  const rest = media.slice(1, 4);
  const more = media.length - 4;
  return (
    <div className="grid gap-0.5">
      <div className="aspect-[4/3] overflow-hidden bg-soft">
        <MediaView media={media[0]} className="size-full" />
      </div>
      <div className="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${rest.length}, 1fr)` }}>
        {rest.map((m, i) => (
          <div key={m.key} className="relative aspect-square overflow-hidden bg-soft">
            <MediaView media={m} className="size-full" />
            {i === rest.length - 1 && more > 0 && (
              <span className="absolute inset-0 flex items-center justify-center bg-ink/50 text-card text-white">
                +{more}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ───────────────────────────────────────────── Instagram

function IgHeader({ who }: { who: Identity }) {
  return (
    <div className="flex items-center gap-2.5 px-3 py-2">
      <BrandAvatar who={who} size="xs" ring />
      <span className="min-w-0 flex-1 truncate text-small font-medium">{who.handle}</span>
      <MoreHorizontal size={16} aria-hidden="true" />
    </div>
  );
}

function IgActions({ count, at }: { count: number; at: number }) {
  return (
    <div aria-hidden="true" className="grid grid-cols-[1fr_auto_1fr] items-center px-3 pt-2.5">
      <span className="flex gap-3.5">
        <Heart size={20} />
        <MessageCircle size={20} />
        <Send size={20} />
      </span>
      <Dots count={count} at={at} />
      <Bookmark size={20} className="justify-self-end" />
    </div>
  );
}

function InstagramPost({ caption, media, goesLiveAt, opened }: ViewProps & { opened: boolean }) {
  const who = useIdentity("instagram");
  const [slide, setSlide] = useState(0);
  const at = Math.min(slide, Math.max(0, media.length - 1));
  const text = caption.trim();
  const cut = feedCut(text);
  return (
    <PhoneFrame label={`Instagram ${opened ? "post, opened" : "feed"}`} bottom={<IgNav />}>
      {opened ? (
        <div className="relative flex items-center justify-center border-b border-line px-3 py-2.5">
          <ChevronLeft size={20} aria-hidden="true" className="absolute left-3" />
          <span className="text-body-sm font-medium">Posts</span>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between px-3 pt-1 pb-2">
            <span className="text-card">Instagram</span>
            <span aria-hidden="true" className="flex gap-3.5">
              <Heart size={20} />
              <Send size={20} />
            </span>
          </div>
          <div aria-hidden="true" className="flex gap-2 overflow-hidden px-3 pb-2.5">
            <span className="flex w-15 shrink-0 flex-col items-center gap-1">
              <span className="size-12 rounded-full bg-soft" />
              <span className="w-full truncate text-center text-small text-muted">Your story</span>
            </span>
            <span className="flex w-15 shrink-0 flex-col items-center gap-1">
              <span className="inline-flex size-12 items-center justify-center">
                <BrandAvatar who={who} size="sm" ring />
              </span>
              <span className="w-full truncate text-center text-small">{who.handle}</span>
            </span>
            {[0, 1, 2].map((i) => (
              <span key={i} className="flex w-15 shrink-0 flex-col items-center gap-1.5">
                <span className="size-12 rounded-full bg-soft" />
                <Placeholder className="h-2 w-9" />
              </span>
            ))}
          </div>
        </>
      )}
      <IgHeader who={who} />
      <Carousel media={media} at={at} onSlide={setSlide} className="aspect-[4/5]" />
      <IgActions count={media.length} at={at} />
      <p className="px-3 pt-2 pb-3 text-small break-words whitespace-pre-line">
        {!text ? (
          <span className="text-muted">{NO_CAPTION}</span>
        ) : opened ? (
          <>
            <span className="font-medium">{who.handle}</span> <Rich text={text} />
          </>
        ) : (
          <>
            <span className="font-medium">{who.handle}</span> {cut.text}
            {cut.cut && <span className="text-muted">… more</span>}
          </>
        )}
      </p>
      {opened && (
        <p className="px-3 pb-4 text-small text-muted">
          {goesLiveAt ? etDay(goesLiveAt, true) : "Just now"}
        </p>
      )}
    </PhoneFrame>
  );
}

function NewBadge() {
  return (
    <span className="absolute top-1.5 right-1.5 flex items-center gap-1 rounded-full bg-surface px-1.5 text-small text-ink">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-spark" />
      New
    </span>
  );
}

/** Tiles for a 3-column profile grid: this post, the link's other posts ("New"), then grey. */
function ProfileTiles({
  current,
  others,
  video,
}: {
  current: PreviewMedia | undefined;
  others: PreviewMedia[];
  video?: boolean;
}) {
  return (
    <div className="grid grid-cols-3 gap-px">
      {gridTiles(current, others, 12).map((t, i) =>
        t.kind === "empty" ? (
          <span key={i} aria-hidden="true" className="aspect-[3/4] bg-soft" />
        ) : (
          <span
            key={i}
            className={`relative aspect-[3/4] overflow-hidden bg-soft ${t.kind === "current" ? "outline-2 -outline-offset-2 outline-flash" : ""}`}
          >
            <MediaView media={t.item} className="size-full" />
            <NewBadge />
            {video && t.item?.type === "video" && (
              <Play
                size={14}
                aria-hidden="true"
                className="absolute bottom-1.5 left-1.5 fill-white text-white"
              />
            )}
          </span>
        ),
      )}
    </div>
  );
}

function InstagramGrid({ media, others }: ViewProps) {
  const who = useIdentity("instagram");
  return (
    <PhoneFrame label="Instagram profile grid" bottom={<IgNav />}>
      <div className="flex items-center justify-between px-3 pt-1 pb-2">
        <span className="text-card">{who.handle}</span>
        <span aria-hidden="true" className="flex gap-3.5">
          <Plus size={20} />
          <MoreHorizontal size={20} />
        </span>
      </div>
      <div className="flex items-center gap-4 px-3">
        <BrandAvatar who={who} size="lg" ring />
        <dl className="flex flex-1 justify-around text-center">
          <div>
            <dt className="sr-only">Posts</dt>
            <dd className="text-body-sm font-medium">{others.length + 1}</dd>
            <dd aria-hidden="true" className="text-small text-muted">
              posts
            </dd>
          </div>
          {["followers", "following"].map((l) => (
            <div key={l} aria-hidden="true" className="flex flex-col items-center gap-1">
              <Placeholder className="mt-1 h-3 w-8" />
              <span className="text-small text-muted">{l}</span>
            </div>
          ))}
        </dl>
      </div>
      <div className="px-3 pt-2.5">
        <p className="text-small font-medium">{who.name}</p>
        {who.website && <p className="text-small text-blue">{who.website}</p>}
      </div>
      <div aria-hidden="true" className="flex gap-1.5 px-3 pt-3">
        <span className="flex-1 rounded-control bg-blue py-1.5 text-center text-small font-medium text-white">
          Follow
        </span>
        <span className="flex-1 rounded-control bg-soft py-1.5 text-center text-small font-medium">
          Message
        </span>
      </div>
      <div aria-hidden="true" className="flex gap-3 px-3 pt-3">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="size-12 rounded-full border border-line bg-soft" />
        ))}
      </div>
      <div aria-hidden="true" className="mt-3 grid grid-cols-3 border-b border-line text-muted">
        <span className="flex justify-center border-b border-ink py-2 text-ink">
          <Grid3x3 size={18} />
        </span>
        <span className="flex justify-center py-2">
          <Clapperboard size={18} />
        </span>
        <span className="flex justify-center py-2">
          <SquareUser size={18} />
        </span>
      </div>
      <ProfileTiles current={media[0]} others={others} />
    </PhoneFrame>
  );
}

// ───────────────────────────────────────────── TikTok

const TikTokNav = ({ dark }: { dark: boolean }) => (
  <NavBar dark={dark}>
    <Home size={20} />
    <Search size={20} />
    <span className="rounded-control bg-current px-2.5 py-0.5">
      <Plus size={14} className={dark ? "text-ink" : "text-white"} />
    </span>
    <MessageCircle size={20} />
    <User size={20} />
  </NavBar>
);

function TikTokPost({ caption, media, opened }: ViewProps & { opened: boolean }) {
  const who = useIdentity("tiktok");
  const text = caption.trim();
  const cut = feedCut(text, 80, 2);
  return (
    <PhoneFrame
      label={`TikTok ${opened ? "post, opened" : "feed"}`}
      dark
      bottom={<TikTokNav dark />}
    >
      <div className="absolute inset-0">
        <MediaView media={media[0]} className="size-full" />
      </div>
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 flex justify-center gap-4 pt-2 text-small text-white drop-shadow"
      >
        <span className="text-white/70">Following</span>
        <span className="border-b-2 border-white font-medium">For You</span>
      </div>
      <div
        aria-hidden="true"
        className="absolute right-2 bottom-4 flex flex-col items-center gap-4 text-white drop-shadow"
      >
        <BrandAvatar who={who} size="sm" />
        <Heart size={24} className="fill-white" />
        <MessageCircle size={24} className="fill-white" />
        <Bookmark size={24} className="fill-white" />
        <Share size={24} />
      </div>
      <div className="absolute inset-x-0 bottom-0 max-h-3/5 overflow-y-auto bg-gradient-to-t from-ink/80 to-transparent px-3 pt-10 pr-14 pb-3 text-white">
        <p className="text-body-sm font-medium">@{who.handle}</p>
        <p className="mt-1 text-small break-words whitespace-pre-line">
          {!text ? (
            <span className="text-white/70">{NO_CAPTION}</span>
          ) : opened ? (
            <Rich text={text} />
          ) : (
            <>
              {cut.text}
              {cut.cut && <span className="font-medium"> … more</span>}
            </>
          )}
        </p>
      </div>
    </PhoneFrame>
  );
}

function TikTokGrid({ media, others }: ViewProps) {
  const who = useIdentity("tiktok");
  return (
    <PhoneFrame label="TikTok profile grid" bottom={<TikTokNav dark={false} />}>
      <p className="px-3 pt-1 pb-3 text-center text-body-sm font-medium">{who.name}</p>
      <div className="flex flex-col items-center gap-2 px-3">
        <BrandAvatar who={who} size="lg" />
        <span className="text-body-sm font-medium">@{who.handle}</span>
        <div aria-hidden="true" className="flex gap-6 pt-1">
          {["Following", "Followers", "Likes"].map((l) => (
            <span key={l} className="flex flex-col items-center gap-1">
              <Placeholder className="h-3 w-8" />
              <span className="text-small text-muted">{l}</span>
            </span>
          ))}
        </div>
        <span
          aria-hidden="true"
          className="mt-1 rounded-control bg-spark px-8 py-1.5 text-small font-medium text-white"
        >
          Follow
        </span>
      </div>
      <div aria-hidden="true" className="mt-3 grid grid-cols-3 border-b border-line text-muted">
        <span className="flex justify-center border-b-2 border-ink py-2 text-ink">
          <Grid3x3 size={18} />
        </span>
        <span className="flex justify-center py-2">
          <Bookmark size={18} />
        </span>
        <span className="flex justify-center py-2">
          <Heart size={18} />
        </span>
      </div>
      <ProfileTiles current={media[0]} others={others} video />
    </PhoneFrame>
  );
}

// ───────────────────────────────────────────── Facebook

function FacebookPost({ caption, media, opened }: ViewProps & { opened: boolean }) {
  const who = useIdentity("facebook");
  const text = caption.trim();
  const cut = feedCut(text, 180, 3);
  return (
    <PhoneFrame
      label={`Facebook ${opened ? "post, opened" : "feed"}`}
      bottom={
        <NavBar>
          <Home size={20} />
          <SquarePlay size={20} />
          <User size={20} />
          <Globe size={20} />
          <MoreHorizontal size={20} />
        </NavBar>
      }
    >
      <div className="flex items-center justify-between px-3 pt-1 pb-2">
        {opened ? (
          <ChevronLeft size={20} aria-hidden="true" />
        ) : (
          <span className="flex items-center gap-1.5 text-card text-blue">
            <FacebookIcon size={20} />
            <span>facebook</span>
          </span>
        )}
        <span aria-hidden="true" className="flex gap-3">
          <Search size={20} />
          <MessageCircle size={20} />
        </span>
      </div>
      {!opened && <div aria-hidden="true" className="h-2 bg-soft" />}
      <div className="flex items-center gap-2.5 px-3 pt-3">
        <BrandAvatar who={who} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-small font-medium">{who.name}</span>
          <span className="flex items-center gap-1 text-small text-muted">
            Just now · <Globe size={11} aria-hidden="true" />
          </span>
        </span>
        <MoreHorizontal size={16} aria-hidden="true" />
      </div>
      <p className="px-3 pt-2 pb-2.5 text-small break-words whitespace-pre-line">
        {!text ? (
          <span className="text-muted">{NO_CAPTION}</span>
        ) : opened ? (
          <Rich text={text} />
        ) : (
          <>
            {cut.text}
            {cut.cut && <span className="font-medium text-muted-strong">… See more</span>}
          </>
        )}
      </p>
      <MediaStack media={media} />
      <div
        aria-hidden="true"
        className="mx-3 flex items-center justify-around border-t border-line py-2.5 text-small text-muted-strong"
      >
        <span className="flex items-center gap-1.5">
          <ThumbsUp size={16} /> Like
        </span>
        <span className="flex items-center gap-1.5">
          <MessageCircle size={16} /> Comment
        </span>
        <span className="flex items-center gap-1.5">
          <Share size={16} /> Share
        </span>
      </div>
    </PhoneFrame>
  );
}

// ───────────────────────────────────────────── X

function XPost({ caption, media, goesLiveAt, opened }: ViewProps & { opened: boolean }) {
  const who = useIdentity("x");
  const text = caption.trim();
  const [fits, over] = splitAtLimit(text, CAPTION_LIMIT.x);
  const shown = media.slice(0, 4);
  const cells = xGrid(shown.length);
  const body = (
    <>
      <p className={`break-words whitespace-pre-line ${opened ? "text-body" : "text-small"}`}>
        {!text ? (
          <span className="text-muted">{NO_CAPTION}</span>
        ) : (
          <>
            <Rich text={fits} />
            {over && (
              <mark
                className="bg-spark-tint text-spark-text"
                title={`${Array.from(over).length} characters over X’s 280`}
              >
                {over}
              </mark>
            )}
          </>
        )}
      </p>
      {shown.length === 1 ? (
        <div
          className="mt-2.5 overflow-hidden rounded-tile border border-line bg-soft"
          style={singleAspect(shown[0])}
        >
          <MediaView media={shown[0]} className="size-full" />
        </div>
      ) : shown.length > 1 ? (
        <div className="mt-2.5 grid aspect-video grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-tile border border-line">
          {shown.map((m, i) => (
            <div
              key={m.key}
              className="overflow-hidden bg-soft"
              style={{ gridColumn: cells[i].col, gridRow: cells[i].row }}
            >
              <MediaView media={m} className="size-full" />
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
  const actions = (
    <div aria-hidden="true" className="mt-2.5 flex items-center justify-between text-muted">
      <MessageCircle size={16} />
      <Repeat2 size={16} />
      <Heart size={16} />
      <BarChart2 size={16} />
      <Bookmark size={16} />
    </div>
  );
  return (
    <PhoneFrame
      label={`X ${opened ? "post, opened" : "feed"}`}
      bottom={
        <NavBar>
          <Home size={20} />
          <Search size={20} />
          <User size={20} />
          <MessageCircle size={20} />
        </NavBar>
      }
    >
      <div className="relative flex items-center justify-center border-b border-line px-3 pt-1 pb-2.5">
        {opened ? (
          <>
            <ChevronLeft size={20} aria-hidden="true" className="absolute left-3" />
            <span className="text-body-sm font-medium">Post</span>
          </>
        ) : (
          <XIcon size={18} />
        )}
      </div>
      {opened ? (
        <div className="px-3 pt-3 pb-4">
          <div className="flex items-center gap-2.5">
            <BrandAvatar who={who} />
            <span className="min-w-0">
              <span className="block truncate text-small font-medium">{who.name}</span>
              <span className="block truncate text-small text-muted">@{who.handle}</span>
            </span>
          </div>
          <div className="mt-2.5">{body}</div>
          <p className="mt-2.5 text-small text-muted">
            {goesLiveAt ? goesLiveLabel(goesLiveAt) : "Just now"}
          </p>
          <div className="border-t border-line">{actions}</div>
        </div>
      ) : (
        <div className="flex gap-2.5 px-3 pt-3 pb-4">
          <BrandAvatar who={who} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-small">
              <span className="font-medium">{who.name}</span>{" "}
              <span className="text-muted">@{who.handle} · now</span>
            </p>
            <div className="mt-0.5">{body}</div>
            {actions}
          </div>
        </div>
      )}
    </PhoneFrame>
  );
}

// ───────────────────────────────────────────── LinkedIn

function LinkedInPost({ caption, media, opened }: ViewProps & { opened: boolean }) {
  const who = useIdentity("linkedin");
  const text = caption.trim();
  const cut = feedCut(text, 210, 3);
  return (
    <PhoneFrame
      label={`LinkedIn ${opened ? "post, opened" : "feed"}`}
      bottom={
        <NavBar>
          <Home size={20} />
          <User size={20} />
          <Plus size={20} />
          <MessageCircle size={20} />
          <Bookmark size={20} />
        </NavBar>
      }
    >
      <div className="flex items-center gap-2.5 px-3 pt-1 pb-2">
        {opened ? (
          <ChevronLeft size={20} aria-hidden="true" />
        ) : (
          <LinkedInIcon size={20} className="text-blue" />
        )}
        <span
          aria-hidden="true"
          className="flex flex-1 items-center gap-1.5 rounded-control bg-soft px-2.5 py-1.5 text-small text-muted"
        >
          <Search size={14} /> Search
        </span>
      </div>
      {!opened && <div aria-hidden="true" className="h-2 bg-soft" />}
      <div className="flex items-center gap-2.5 px-3 pt-3">
        <BrandAvatar who={who} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-small font-medium">{who.name}</span>
          <Placeholder className="h-2 w-16" />
          <span className="flex items-center gap-1 text-small text-muted">
            Now · <Globe size={11} aria-hidden="true" />
          </span>
        </span>
        <span className="text-small font-medium text-blue">+ Follow</span>
      </div>
      <p className="px-3 pt-2 pb-2.5 text-small break-words whitespace-pre-line">
        {!text ? (
          <span className="text-muted">{NO_CAPTION}</span>
        ) : opened ? (
          <Rich text={text} />
        ) : (
          <>
            {cut.text}
            {cut.cut && <span className="text-muted">…see more</span>}
          </>
        )}
      </p>
      <MediaStack media={media} />
      <div
        aria-hidden="true"
        className="mx-3 flex items-center justify-around border-t border-line py-2.5 text-small text-muted-strong"
      >
        <span className="flex flex-col items-center gap-0.5">
          <ThumbsUp size={16} /> Like
        </span>
        <span className="flex flex-col items-center gap-0.5">
          <MessageCircle size={16} /> Comment
        </span>
        <span className="flex flex-col items-center gap-0.5">
          <Repeat2 size={16} /> Repost
        </span>
        <span className="flex flex-col items-center gap-0.5">
          <Send size={16} /> Send
        </span>
      </div>
    </PhoneFrame>
  );
}
