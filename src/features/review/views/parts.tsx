// What every platform view shares (Review preview, 22d / 22e; round 2, 11 Dec): caption text with a "more" that
// opens the rest inline (like the apps), a carousel, dots, the bottom bar, profile tiles, story progress bars
// and a full-screen frame switcher.
import { ChevronLeft, ChevronRight, Clapperboard, Play } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { PreviewMedia } from "../identity";
import { MediaView } from "../PhoneFrame";
import { captionParts, feedCut, gridTiles } from "../review-rules";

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

/** A carousel: swipe, or the arrows; "1/6" in the corner (unless `counter` is false). */
export function Carousel({
  media,
  at,
  onSlide,
  className,
  counter = true,
}: {
  media: PreviewMedia[];
  at: number;
  onSlide: (i: number) => void;
  className: string;
  counter?: boolean;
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
          {counter && (
            <span className="absolute top-2.5 right-2.5 rounded-full bg-ink/70 px-2 py-0.5 text-small text-white">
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
      className={`absolute top-1/2 ${dir === "prev" ? "left-1" : "right-1"} z-10 inline-flex size-11 -translate-y-1/2 items-center justify-center disabled:hidden`}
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
                : "size-1.5 bg-blue"
              : `${(i === start && start > 0) || (i === start + 4 && start + 5 < count) ? "size-1" : "size-1.5"} ${light ? "bg-white/50" : "bg-line-strong"}`
          }`}
        />
      ))}
    </span>
  );
}

export function NavBar({ dark = false, children }: { dark?: boolean; children: ReactNode }) {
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

function NewBadge() {
  return (
    <span className="absolute top-1.5 right-1.5 flex items-center gap-1 rounded-full bg-surface px-1.5 text-small text-ink">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-spark" />
      New
    </span>
  );
}

/** Tiles for a 3-column profile grid: this post, the link's other posts ("New"), then grey. */
export function ProfileTiles({
  current,
  others,
  video,
  reel,
}: {
  current: PreviewMedia | undefined;
  others: PreviewMedia[];
  video?: boolean;
  /** This post is a Reel (Instagram marks it). */
  reel?: boolean;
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
            {reel && t.kind === "current" && (
              <Clapperboard
                size={14}
                aria-label="Reel"
                className="absolute top-1.5 left-1.5 text-white drop-shadow"
              />
            )}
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
  if (count < 2) return null;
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
