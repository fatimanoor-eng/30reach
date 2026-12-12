// "In the feed" (review flow, 3 Dec; the author too in S6, 4 Dec 2026, Figma 19c): the post as it will look in
// a phone feed for its platform, with the caption from the card. Built from VisualSvg (the same render as the
// editor and Download).
//   instagram  profile row, the post (swipe through a carousel), action icons, the caption under it
//   tiktok     full-bleed 9:16, the icon rail on the right, the name and caption over the bottom
//   story      full-bleed 9:16, progress bars and the name on top, a reply bar (Stories have no caption)
//   text-first LinkedIn, Facebook and X: name and caption above the picture, the reactions row under it
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Heart,
  MessageCircle,
  MessageSquare,
  Repeat2,
  Send,
  Share,
  ThumbsUp,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { initialsFor } from "../../lib/auth/domain";
import { useClient } from "../../lib/useClient";
import { useAssetUrls, useBrandAssets } from "../brand/brand-api";
import { useLogoUrl } from "../clients/clients-api";
import { VisualSvg } from "./render/VisualSvg";
import { useSpecUrls } from "./studio-api";
import { FEED_NAME, feedKind } from "./feed-logic";
import { toVisual, type VisualFormat, type VisualSpec } from "./visual-spec";

export function FeedMock({
  spec,
  caption,
  platform,
  format,
  className = "",
}: {
  spec: VisualSpec;
  caption?: string | null;
  platform?: string | null;
  format?: VisualFormat | null;
  className?: string;
}) {
  const client = useClient();
  const name = client.data?.short_name?.trim() || client.data?.name || "";
  const assets = useBrandAssets(client.data?.id);
  const logos = (assets.data ?? []).filter((a) => a.kind === "logo");
  const logoUrls = useAssetUrls(logos);
  const clientLogo = useLogoUrl(client.data?.logo_path);
  const logo = (logos[0] && logoUrls.data?.get(logos[0].path)) || clientLogo.data || null;
  const urls = useSpecUrls([spec]);
  const [slide, setSlide] = useState(0);
  const last = spec.slides.length - 1;
  const at = Math.min(slide, last);
  const text = caption?.trim();
  const kind = feedKind(platform, format);

  const avatar = (size: "sm" | "md" = "md") =>
    logo ? (
      <img
        src={logo}
        alt=""
        className={`${size === "sm" ? "size-7" : "size-8"} shrink-0 rounded-full border border-line bg-surface object-contain`}
      />
    ) : (
      <Avatar initials={initialsFor(name, "")} tone="user" size={size} />
    );

  const post = (
    <Swipe at={at} last={last} onSlide={setSlide}>
      <VisualSvg visual={toVisual(spec, at, urls.data)} className="block w-full" />
    </Swipe>
  );
  const noCaption = (
    <span className="text-muted">No caption yet. Add one on the calendar card.</span>
  );
  const frame = `mx-auto w-full max-w-90 overflow-hidden rounded-sheet border-4 border-ink shadow-sm ${className}`;

  if (kind === "tiktok" || kind === "story")
    return (
      <figure aria-label={`In the feed: ${FEED_NAME[kind]}`} className={`${frame} bg-ink`}>
        <div className="relative">
          {post}
          {kind === "story" ? (
            <div className="pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-ink/50 to-transparent px-3 pt-2.5 pb-6 text-white">
              <div aria-hidden="true" className="mb-2.5 flex gap-1">
                {spec.slides.map((_, i) => (
                  <span
                    key={i}
                    className={`h-0.5 flex-1 rounded-full ${i <= at ? "bg-white" : "bg-white/40"}`}
                  />
                ))}
              </div>
              <span className="flex items-center gap-2">
                {avatar("sm")}
                <span className="truncate text-body-sm font-medium">{name}</span>
                <span className="text-small text-white/70">2h</span>
              </span>
            </div>
          ) : (
            <>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-2 bottom-20 flex flex-col items-center gap-4 text-white drop-shadow"
              >
                {avatar("sm")}
                <Heart size={24} />
                <MessageCircle size={24} />
                <Bookmark size={24} />
                <Share size={24} />
              </div>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/70 to-transparent px-3 pt-10 pr-14 pb-3 text-white">
                <p className="text-body-sm font-medium">@{handleOf(name)}</p>
                <p className="mt-1 line-clamp-2 text-small break-words">
                  {text || "No caption yet. Add one on the calendar card."}
                </p>
              </div>
            </>
          )}
        </div>
        {kind === "story" && (
          <div aria-hidden="true" className="flex items-center gap-3 px-3 py-2.5 text-white">
            <span className="flex-1 rounded-full border border-white/50 px-3 py-1.5 text-small text-white/70">
              Send message
            </span>
            <Heart size={20} />
            <Send size={20} />
          </div>
        )}
      </figure>
    );

  if (kind === "text-first")
    return (
      <figure
        aria-label={`In the feed: ${platformName(platform)}`}
        className={`${frame} bg-surface`}
      >
        <div className="flex items-center gap-2.5 px-3 pt-3">
          {avatar()}
          <span className="min-w-0">
            <span className="block truncate text-body-sm font-medium">{name}</span>
            <span className="block text-small text-muted">1h</span>
          </span>
        </div>
        <figcaption className="px-3 pt-2 pb-3 text-body-sm">
          {text ? (
            <span className="line-clamp-3 break-words whitespace-pre-line">{text}</span>
          ) : (
            noCaption
          )}
        </figcaption>
        {post}
        <div
          aria-hidden="true"
          className="flex items-center justify-around border-t border-line px-2 py-2.5 text-small text-muted"
        >
          {platform === "x" ? (
            <>
              <MessageCircle size={18} />
              <Repeat2 size={18} />
              <Heart size={18} />
              <Bookmark size={18} />
            </>
          ) : (
            <>
              <span className="flex items-center gap-1.5">
                <ThumbsUp size={16} /> Like
              </span>
              <span className="flex items-center gap-1.5">
                <MessageSquare size={16} /> Comment
              </span>
              <span className="flex items-center gap-1.5">
                <Repeat2 size={16} /> Share
              </span>
            </>
          )}
        </div>
      </figure>
    );

  return (
    <figure aria-label="In the feed" className={`${frame} bg-surface`}>
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        {avatar()}
        <span className="truncate text-body-sm font-medium">{name}</span>
      </div>
      {post}
      <div aria-hidden="true" className="flex items-center gap-3.5 px-3 pt-2.5 text-ink">
        <Heart size={20} />
        <MessageCircle size={20} />
        <Send size={20} />
        {last > 0 && (
          <span className="mx-auto flex gap-1">
            {spec.slides.map((_, i) => (
              <span
                key={i}
                className={`size-1.5 rounded-full ${i === at ? "bg-blue" : "bg-line"}`}
              />
            ))}
          </span>
        )}
        <Bookmark size={20} className="ml-auto" />
      </div>
      <figcaption className="px-3 pt-2 pb-4 text-body-sm">
        {text ? (
          <span className="line-clamp-4 break-words whitespace-pre-line">
            <span className="font-medium">{name}</span> {text}
          </span>
        ) : (
          noCaption
        )}
      </figcaption>
    </figure>
  );
}

const platformName = (p: string | null | undefined) =>
  p === "facebook" ? "Facebook" : p === "x" ? "X" : "LinkedIn";

/** "Acme Studio" → "acmestudio" (a stand-in handle for the mock). */
const handleOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "") || "brand";

/** The post, swiped (or tapped through) slide by slide. */
function Swipe({
  at,
  last,
  onSlide,
  children,
}: {
  at: number;
  last: number;
  onSlide: (i: number) => void;
  children: ReactNode;
}) {
  const [startX, setStartX] = useState<number | null>(null);
  return (
    <div
      className="relative touch-pan-y"
      onPointerDown={(e) => setStartX(e.clientX)}
      onPointerUp={(e) => {
        if (startX == null) return;
        const dx = e.clientX - startX;
        setStartX(null);
        if (dx < -40) onSlide(Math.min(last, at + 1));
        else if (dx > 40) onSlide(Math.max(0, at - 1));
      }}
    >
      {children}
      {last > 0 && (
        <>
          <span className="absolute top-2.5 right-2.5 rounded-full bg-ink/70 px-2 py-0.5 text-small text-white">
            {at + 1}/{last + 1}
          </span>
          <button
            type="button"
            aria-label="Previous slide"
            disabled={at === 0}
            onClick={() => onSlide(at - 1)}
            className="absolute top-1/2 left-1 inline-flex size-11 -translate-y-1/2 items-center justify-center disabled:hidden"
          >
            <span className="inline-flex size-7 items-center justify-center rounded-full bg-surface/90 text-ink shadow-sm">
              <ChevronLeft size={16} aria-hidden="true" />
            </span>
          </button>
          <button
            type="button"
            aria-label="Next slide"
            disabled={at === last}
            onClick={() => onSlide(at + 1)}
            className="absolute top-1/2 right-1 inline-flex size-11 -translate-y-1/2 items-center justify-center disabled:hidden"
          >
            <span className="inline-flex size-7 items-center justify-center rounded-full bg-surface/90 text-ink shadow-sm">
              <ChevronRight size={16} aria-hidden="true" />
            </span>
          </button>
        </>
      )}
    </div>
  );
}
