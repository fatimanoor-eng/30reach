// 22a / 22b "Post": the post as one card at a readable size: who posts it and when, the media with the pins
// (a click or tap drops one), and the platform's caption. Polls and link cards show under the caption.
import { Bookmark, Heart, MessageCircle, Send } from "lucide-react";
import { useIdentity } from "../identity";
import { BrandAvatar } from "../PhoneFrame";
import { type MediaPin, PinnedMedia, type PinSpot } from "../PinnedMedia";
import { captionFor, hasCaption, pollFooter } from "../review-formats";
import { goesLiveLabel, type ReviewPlatform } from "../review-rules";
import { weekdayDay } from "../review-share";
import { LinkCard, PollBox } from "../views/formats";
import { Dots, NO_CAPTION, Rich } from "../views/parts";
import { slidesOf } from "../views/shape";
import type { PublicPost } from "./public-api";

export function PostCard({
  post,
  platform,
  slide,
  onSlide,
  pins,
  draft,
  onPlace,
  active,
  onPin,
}: {
  post: PublicPost;
  platform: ReviewPlatform;
  slide: number;
  onSlide: (slide: number) => void;
  pins: MediaPin[];
  draft: PinSpot | null;
  onPlace: (spot: PinSpot) => void;
  active: string | null;
  onPin: (id: string) => void;
}) {
  const who = useIdentity(platform);
  const format = post.formats[platform] ?? null;
  const caption = captionFor(platform, post.caption, post.captions).trim();
  const slides = slidesOf(post.media);
  const at = Math.min(slide, Math.max(0, slides.length - 1));
  const when = post.goes_live_at
    ? `${weekdayDay(post.goes_live_at).split(" ")[0]} ${goesLiveLabel(post.goes_live_at)}`
    : null;

  return (
    <article
      aria-label={`${platform === "x" ? "X" : platform[0].toUpperCase() + platform.slice(1)} post`}
      className="overflow-hidden rounded-card border border-line bg-surface shadow-sm"
    >
      <header className="flex items-center gap-2.5 px-3.5 py-3">
        <BrandAvatar who={who} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-body-sm font-medium">{who.handle}</p>
          {when && <p className="truncate text-small text-muted">{when}</p>}
        </div>
        {slides.length > 1 && (
          <span className="font-mono text-small text-muted">
            {at + 1}/{slides.length}
          </span>
        )}
      </header>

      {post.media.length > 0 && (
        <PinnedMedia
          media={post.media}
          slide={at}
          onSlide={onSlide}
          pins={pins}
          draft={draft}
          onPlace={onPlace}
          boxes
          active={active}
          onPin={onPin}
        />
      )}

      {platform === "instagram" && post.media.length > 0 && (
        <div aria-hidden="true" className="grid grid-cols-[1fr_auto_1fr] items-center px-3.5 pt-3">
          <span className="flex gap-3.5">
            <Heart size={22} />
            <MessageCircle size={22} />
            <Send size={22} />
          </span>
          <Dots count={slides.length} at={at} />
          <Bookmark size={22} className="justify-self-end" />
        </div>
      )}

      {hasCaption(format) && (
        <p className="px-3.5 pt-2.5 pb-4 text-body-sm break-words whitespace-pre-line">
          {caption ? (
            <>
              <span className="font-medium">{who.handle}</span> <Rich text={caption} />
            </>
          ) : (
            <span className="text-muted">{NO_CAPTION}</span>
          )}
        </p>
      )}
      {format === "poll" && (platform === "x" || platform === "linkedin") && post.poll && (
        <div className="px-3.5 pb-4">
          <PollBox
            poll={post.poll}
            question=""
            footer={pollFooter(platform, post.poll)}
            style={platform}
          />
        </div>
      )}
      {format === "link" && platform !== "instagram" && platform !== "tiktok" && (
        <div className="pb-4">
          <LinkCard link={post.link} style={platform} />
        </div>
      )}
    </article>
  );
}
