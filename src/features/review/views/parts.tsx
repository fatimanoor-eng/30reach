// What every platform view shares (Review preview, 22d / 22e; round 2, 11 Dec): caption text with a "more" that
// opens the rest inline (like the apps), a carousel, dots, the bottom bar, profile tiles, story progress bars
// and a full-screen frame switcher.
// Round D (15 Dec 2026, phone kits 8009–8016): the kits' tab bar (with the home indicator, labels for LinkedIn and
// TikTok), "This post" (a yellow outline and tag) on profile views, and the carousel's slide shared with the notes
// (PinLayer) so pins sit on the phone.
import { ChevronLeft, ChevronRight, Clapperboard, Play } from "lucide-react";
import { type ReactNode, useState } from "react";
import { GRID_SIZE, type GridItem } from "../../../../supabase/functions/_shared/profile-grid";
import { useProfileGrid } from "../grid-context";
import type { Identity, PreviewMedia } from "../identity";
import { BrandAvatar, HomeIndicator, MediaView, Placeholder } from "../PhoneFrame";
import { Shot } from "../PinLayer";
import { usePinLayer, useSlide } from "../pin-layer";
import { captionParts, etDay, feedCut } from "../review-rules";

export const NO_CAPTION = "No caption yet.";

/** Caption text; hashtags in blue when `tags`. */
export function Rich({ text, tags = true }: { text: string; tags?: boolean }) {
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

/**
 * A feed caption cut at about `max` characters (or `lines` lines) with the platform's "more"; tapping it opens
 * the whole caption in place, as the apps do. A changed caption starts cut again.
 */
export function CaptionText({
  text,
  max,
  lines,
  more,
  moreClass = "text-muted",
  opened = false,
  tags = true,
}: {
  text: string;
  max: number;
  lines: number;
  /** "… more", "… See more", "…see more". */
  more: string;
  moreClass?: string;
  /** Show it all (the opened view). */
  opened?: boolean;
  tags?: boolean;
}) {
  const [openFor, setOpenFor] = useState<string | null>(null);
  const cut = feedCut(text, max, lines);
  if (opened || openFor === text || !cut.cut)
    return <Rich text={text} tags={tags && (opened || openFor === text)} />;
  return (
    <>
      {cut.text}
      <button
        type="button"
        aria-expanded={false}
        onClick={() => setOpenFor(text)}
        // A 44 px target that doesn't push the line apart.
        className={`-my-4 inline-flex min-h-11 items-center align-middle ${moreClass}`}
      >
        {more}
      </button>
    </>
  );
}

/**
 * A carousel: swipe, or the arrows; "1/6" in the corner (unless `counter` is false). The slide is the notes' when
 * the preview carries them (PinLayer); while the team can draw, a drag draws a box instead of swiping.
 */
export function Carousel({
  media,
  className,
  counter = true,
}: {
  media: PreviewMedia[];
  className: string;
  counter?: boolean;
}) {
  const [at, onSlide] = useSlide(media.length);
  const drawing = !!usePinLayer()?.onPlace;
  const [startX, setStartX] = useState<number | null>(null);
  const last = Math.max(0, media.length - 1);
  return (
    <div
      className={`relative touch-pan-y overflow-hidden bg-soft ${className}`}
      onPointerDown={(e) => !drawing && setStartX(e.clientX)}
      onPointerUp={(e) => {
        if (startX == null) return;
        const dx = e.clientX - startX;
        setStartX(null);
        if (dx < -40) onSlide(Math.min(last, at + 1));
        else if (dx > 40) onSlide(Math.max(0, at - 1));
      }}
    >
      <Shot media={media} index={at} className="size-full" />
      {last > 0 && (
        <>
          {counter && (
            <span className="pointer-events-none absolute top-2.5 right-2.5 z-10 rounded-full bg-ink/60 px-2 py-0.5 text-phone-sm text-white">
              {at + 1}/{last + 1}
            </span>
          )}
          <SlideButton dir="prev" disabled={at === 0} onClick={() => onSlide(at - 1)} />
          <SlideButton dir="next" disabled={at === last} onClick={() => onSlide(at + 1)} />
        </>
      )}
    </div>
  );
}

export function SlideButton({
  dir,
  disabled,
  onClick,
  label,
}: {
  dir: "prev" | "next";
  disabled: boolean;
  onClick: () => void;
  label?: string;
}) {
  const Icon = dir === "prev" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      aria-label={label ?? (dir === "prev" ? "Previous slide" : "Next slide")}
      disabled={disabled}
      onClick={onClick}
      className={`absolute top-1/2 ${dir === "prev" ? "left-1" : "right-1"} z-20 inline-flex size-11 -translate-y-1/2 items-center justify-center disabled:hidden`}
    >
      <span className="inline-flex size-7 items-center justify-center rounded-full bg-surface/90 text-ink shadow-sm">
        <Icon size={16} aria-hidden="true" />
      </span>
    </button>
  );
}

/** Instagram-style dots: at most 5 show, moving with the slide (as the app does on long carousels). */
export function Dots({ count, at, light = false }: { count: number; at: number; light?: boolean }) {
  // An empty cell keeps the bookmark on the right in Instagram's 3-column action row.
  if (count < 2) return <span aria-hidden="true" />;
  const start = Math.max(0, Math.min(count - 5, at - 2));
  const shown = Array.from({ length: Math.min(5, count) }, (_, i) => start + i);
  return (
    <span aria-hidden="true" className="flex items-center gap-1">
      {shown.map((i) => (
        <span
          key={i}
          className={`rounded-full ${
            i === at
              ? light
                ? "size-1.5 bg-white"
                : "size-1.5 bg-ig-blue"
              : `${(i === start && start > 0) || (i === start + 4 && start + 5 < count) ? "size-1" : "size-1.5"} ${light ? "bg-white/50" : "bg-line-strong"}`
          }`}
        />
      ))}
    </span>
  );
}

/** The app's bottom bar (kits: 56 px, the home indicator under the tabs). Tabs are <NavTab>s. */
export function NavBar({ dark = false, children }: { dark?: boolean; children: ReactNode }) {
  return (
    <div
      aria-hidden="true"
      className={`relative h-14 shrink-0 border-t ${
        dark ? "border-sidebar-line bg-black text-white" : "border-line bg-surface text-ink"
      }`}
    >
      <div className="flex items-start justify-around px-1.5 pt-1.5">{children}</div>
      <HomeIndicator dark={dark} />
    </div>
  );
}

/** One tab: its icon, and a label under it (LinkedIn, TikTok); `bar`: LinkedIn's line over the active tab. */
export function NavTab({
  children,
  label,
  active = false,
  bar = false,
}: {
  children: ReactNode;
  label?: string;
  active?: boolean;
  bar?: boolean;
}) {
  return (
    <span
      className={`relative flex min-w-11 flex-col items-center gap-0.5 ${label && !active ? "opacity-60" : ""}`}
    >
      {bar && active && <span className="absolute -top-1.5 h-0.5 w-7.5 rounded-full bg-current" />}
      <span className="flex h-6 items-center">{children}</span>
      {label && <span className="text-phone-sm leading-none whitespace-nowrap">{label}</span>}
    </span>
  );
}

/** "This post" (kits): the small yellow tag on the post in a profile. */
export function ThisPostTag({ className = "" }: { className?: string }) {
  return (
    <span
      className={`pointer-events-none z-10 rounded-xs bg-flash px-1.5 py-px text-phone-sm leading-tight font-medium whitespace-nowrap text-ink ${className}`}
    >
      This post
    </span>
  );
}

/** The post on a profile page (Facebook, X, LinkedIn): outlined in yellow, tagged at the top right. */
export function ThisPost({
  children,
  className = "",
  tagClass = "top-2 right-3",
}: {
  children: ReactNode;
  className?: string;
  /** Where the tag sits (Facebook: left of the post's "…"). */
  tagClass?: string;
}) {
  return (
    <div
      data-testid="this-post"
      className={`relative outline-3 -outline-offset-3 outline-flash ${className}`}
    >
      <ThisPostTag className={`absolute ${tagClass}`} />
      {children}
    </div>
  );
}

/** A grid tile's picture: a still for videos (a dozen playing at once is too much), grey for text and PDFs. */
function TileMedia({ media }: { media: PreviewMedia | null }) {
  if (media?.url && media.type === "video")
    return (
      <video
        src={media.url}
        muted
        playsInline
        preload="metadata"
        aria-hidden="true"
        className="block size-full bg-ink object-cover"
      />
    );
  if (media?.url && media.type === "image")
    return <MediaView media={media} className="size-full" />;
  return <span aria-hidden="true" className="block size-full bg-soft" />;
}

/**
 * Round F: a 3-column profile grid (3:4, 1 px apart) from the page's grid (grid-context): this post (outlined,
 * "This post"), the client's real posts and approved Review posts, newest first; grey tiles only when nothing real
 * is shown. Without a grid (the kits page): this post and 11 grey tiles. `views`: TikTok's play count on each (a
 * grey bar: we don't have it).
 */
export function ProfileTiles({
  current,
  views = false,
  reel = false,
}: {
  current: PreviewMedia | undefined;
  views?: boolean;
  /** This post is a Reel (Instagram marks it). */
  reel?: boolean;
}) {
  const grid = useProfileGrid();
  const items = grid?.items ?? [{ key: "this", source: "this" as const }];
  const fill = grid ? grid.fill : GRID_SIZE - 1;
  return (
    <div data-testid="profile-grid" className="grid grid-cols-3 gap-px">
      {items.map((t) =>
        t.source === "this" ? (
          <span
            key={t.key}
            data-testid="this-post"
            className="relative aspect-[3/4] overflow-hidden bg-soft outline-3 -outline-offset-3 outline-flash"
          >
            <MediaView media={current} className="size-full" />
            <ThisPostTag className="absolute top-1.5 left-1.5" />
            {reel && (
              <Clapperboard
                size={14}
                aria-label="Reel"
                className="absolute top-1.5 right-1.5 text-white drop-shadow"
              />
            )}
          </span>
        ) : (
          <span
            key={t.key}
            data-testid="grid-tile"
            data-source={t.source}
            className="relative aspect-[3/4] overflow-hidden bg-soft"
          >
            <TileMedia media={"media" in t ? t.media : null} />
            {views && (
              <span
                aria-hidden="true"
                className="absolute bottom-1.5 left-1.5 flex items-center gap-1 text-white drop-shadow"
              >
                <Play size={10} className="fill-white" />
                <Placeholder dark className="h-1.5 w-5" />
              </span>
            )}
          </span>
        ),
      )}
      {Array.from({ length: fill }, (_, i) => (
        <span key={`fill${i}`} aria-hidden="true" className="aspect-[3/4] bg-soft" />
      ))}
    </div>
  );
}

/**
 * Round F, for the platforms whose page is a list (Facebook, X, LinkedIn): the grid's posts newer than this one
 * above it, this post (`children`), then the older ones, each as a short row (date, caption, picture).
 */
export function GridPosts({ who, children }: { who: Identity; children: ReactNode }) {
  const grid = useProfileGrid();
  const items = grid?.items ?? [];
  const at = items.findIndex((t) => t.source === "this");
  const row = (t: GridItem<PreviewMedia>) => (
    <div
      key={t.key}
      data-testid="grid-post"
      data-source={t.source}
      className="border-t-6 border-bg px-3 py-3 text-phone"
    >
      <div className="flex items-center gap-2">
        <BrandAvatar who={who} className="size-8" />
        <span className="min-w-0">
          <span className="block truncate font-semibold">{who.name}</span>
          <span className="block text-phone-sm text-muted">{t.date ? etDay(t.date) : ""}</span>
        </span>
      </div>
      {t.caption.trim() && (
        <p className="line-clamp-3 pt-2 break-words whitespace-pre-line">{t.caption.trim()}</p>
      )}
      {t.media?.url && t.media.type !== "pdf" && (
        <span className="mt-2 block aspect-[4/3] overflow-hidden rounded-xs bg-soft">
          <TileMedia media={t.media} />
        </span>
      )}
    </div>
  );
  return (
    <>
      {at > 0 && items.slice(0, at).map(row)}
      {children}
      {items.slice(at + 1).map(row)}
    </>
  );
}

/** Story progress bars: one per frame, the ones seen filled. */
export function StoryBars({ count, at }: { count: number; at: number }) {
  return (
    <div aria-hidden="true" className="flex gap-1 px-2 pt-1">
      {Array.from({ length: Math.max(1, count) }, (_, i) => (
        <span key={i} className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/40">
          <span
            className={`block h-full bg-white ${i < at ? "w-full" : i === at ? "w-1/3" : "w-0"}`}
          />
        </span>
      ))}
    </div>
  );
}

/** Tap the left or right of a story to move between frames (as in the apps). */
export function FrameButtons({
  count,
  at,
  onFrame,
}: {
  count: number;
  at: number;
  onFrame: (i: number) => void;
}) {
  const drawing = !!usePinLayer()?.onPlace;
  if (count < 2) return null;
  // While the team can draw on the frame, the arrows move between frames instead.
  if (drawing)
    return (
      <>
        <SlideButton
          dir="prev"
          label="Previous frame"
          disabled={at === 0}
          onClick={() => onFrame(at - 1)}
        />
        <SlideButton
          dir="next"
          label="Next frame"
          disabled={at === count - 1}
          onClick={() => onFrame(at + 1)}
        />
      </>
    );
  return (
    <>
      <button
        type="button"
        aria-label="Previous frame"
        disabled={at === 0}
        onClick={() => onFrame(at - 1)}
        className="absolute inset-y-16 left-0 z-10 w-1/3"
      />
      <button
        type="button"
        aria-label="Next frame"
        disabled={at === count - 1}
        onClick={() => onFrame(at + 1)}
        className="absolute inset-y-16 right-0 z-10 w-1/3"
      />
    </>
  );
}
