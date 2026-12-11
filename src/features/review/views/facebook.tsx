// Facebook (22d; round 2, 11 Dec). Current app (Meta, Dec 2025 redesign): "facebook" top left with create,
// search and Messenger on the right; bottom bar Home, Reels, Friends, Marketplace, Notifications, Profile; post
// header with "…" and a close X; multi-photo posts in Facebook's standard grid.
//   Text · Photo · Photos (2 side by side; 3 = one big, two under; 4 = 2 × 2; 5+ = 2 over 3 with "+N")
//   Video · Reel (feed card; full screen with the right rail) · Story (stories row; full screen) · Link (card)
import {
  Bell,
  ChevronLeft,
  Globe,
  Heart,
  Home,
  MessageCircle,
  MoreHorizontal,
  Music2,
  Plus,
  Search,
  Send,
  Share,
  SquarePlay,
  Store,
  ThumbsUp,
  User,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import { type Identity, type PreviewMedia, useIdentity } from "../identity";
import { BrandAvatar, MediaView, PhoneFrame, Placeholder } from "../PhoneFrame";
import { LinkCard } from "./formats";
import { CaptionText, FrameButtons, NavBar, NO_CAPTION, StoryBars } from "./parts";
import { singleAspect } from "./shape";
import type { ViewProps } from "./types";

const FbNav = ({ dark = false }: { dark?: boolean }) => (
  <NavBar dark={dark}>
    <Home size={20} />
    <SquarePlay size={20} />
    <Users size={20} />
    <Store size={20} />
    <Bell size={20} />
    <User size={20} />
  </NavBar>
);

function FbTop({ opened }: { opened: boolean }) {
  return (
    <div className="flex items-center justify-between px-3 pt-1 pb-2">
      {opened ? (
        <ChevronLeft size={20} aria-hidden="true" />
      ) : (
        <span className="text-card font-medium text-blue">facebook</span>
      )}
      <span aria-hidden="true" className="flex gap-2">
        {[Plus, Search, MessageCircle].map((Icon, i) => (
          <span
            key={i}
            className="inline-flex size-7 items-center justify-center rounded-full bg-soft"
          >
            <Icon size={15} />
          </span>
        ))}
      </span>
    </div>
  );
}

function FbHeader({ who }: { who: Identity }) {
  return (
    <div className="flex items-center gap-2.5 px-3 pt-3">
      <BrandAvatar who={who} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-small font-medium">{who.name}</span>
        <span className="flex items-center gap-1 text-small text-muted">
          Just now · <Globe size={11} aria-hidden="true" />
        </span>
      </span>
      <span aria-hidden="true" className="flex items-center gap-2 text-muted-strong">
        <MoreHorizontal size={16} />
        <X size={16} />
      </span>
    </div>
  );
}

/** Facebook's photo grid. */
export function FbPhotos({ media }: { media: PreviewMedia[] }) {
  if (!media.length) return null;
  if (media.length === 1)
    return (
      <div className="overflow-hidden bg-soft" style={singleAspect(media[0])}>
        <MediaView media={media[0]} className="size-full" />
      </div>
    );
  const tile = (m: PreviewMedia, extra?: number) => (
    <div key={m.key} className="relative overflow-hidden bg-soft">
      <MediaView media={m} className="size-full" />
      {!!extra && (
        <span className="absolute inset-0 flex items-center justify-center bg-ink/50 text-card text-white">
          +{extra}
        </span>
      )}
    </div>
  );
  if (media.length === 2)
    return (
      <div className="grid aspect-square grid-cols-2 gap-0.5">{media.map((m) => tile(m))}</div>
    );
  if (media.length === 3)
    return (
      <div className="grid aspect-square grid-cols-2 grid-rows-[3fr_2fr] gap-0.5">
        <div className="col-span-2 grid">{tile(media[0])}</div>
        {tile(media[1])}
        {tile(media[2])}
      </div>
    );
  if (media.length === 4)
    return (
      <div className="grid aspect-square grid-cols-2 grid-rows-2 gap-0.5">
        {media.map((m) => tile(m))}
      </div>
    );
  return (
    <div className="grid aspect-square grid-rows-[3fr_2fr] gap-0.5">
      <div className="grid grid-cols-2 gap-0.5">{media.slice(0, 2).map((m) => tile(m))}</div>
      <div className="grid grid-cols-3 gap-0.5">
        {media.slice(2, 5).map((m, i) => tile(m, i === 2 ? media.length - 5 : 0))}
      </div>
    </div>
  );
}

function FbActions() {
  return (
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
  );
}

export function FacebookPost({
  caption,
  media,
  format,
  link,
  opened,
}: ViewProps & { opened: boolean }) {
  const who = useIdentity("facebook");
  const text = caption.trim();
  const kind = format === "reel" ? "reel in the feed" : opened ? "post, opened" : "feed";
  return (
    <PhoneFrame label={`Facebook ${kind}`} bottom={<FbNav />}>
      <FbTop opened={opened} />
      {!opened && <div aria-hidden="true" className="h-2 bg-soft" />}
      <FbHeader who={who} />
      <p className="px-3 pt-2 pb-2.5 text-small break-words whitespace-pre-line">
        {!text ? (
          <span className="text-muted">{NO_CAPTION}</span>
        ) : (
          <CaptionText
            text={text}
            max={180}
            lines={3}
            more="… See more"
            moreClass="font-medium text-muted-strong"
            opened={opened}
          />
        )}
      </p>
      {format === "link" ? (
        <LinkCard link={link} style="facebook" />
      ) : format === "reel" ? (
        <div className="relative aspect-[4/5] overflow-hidden bg-soft">
          <MediaView media={media[0]} className="size-full" />
          <span className="absolute top-2 left-2 rounded-full bg-ink/70 px-2 py-0.5 text-small text-white">
            Reel
          </span>
        </div>
      ) : (
        <FbPhotos media={media} />
      )}
      <FbActions />
    </PhoneFrame>
  );
}

/** A Reel, full screen: right rail (like, comment, share, more), the page and Follow, caption and audio. */
export function FacebookReel({ caption, media }: ViewProps) {
  const who = useIdentity("facebook");
  const text = caption.trim();
  return (
    <PhoneFrame label="Facebook reel, full screen" dark bottom={<FbNav dark />}>
      <div className="absolute inset-0">
        <MediaView media={media[0]} className="size-full" />
      </div>
      <div className="absolute inset-x-0 top-0 flex items-center justify-between px-3 pt-1 text-white drop-shadow">
        <span className="text-body-sm font-medium">Reels</span>
        <Search size={18} aria-hidden="true" />
      </div>
      <div
        aria-hidden="true"
        className="absolute right-2 bottom-4 flex flex-col items-center gap-4 text-white drop-shadow"
      >
        <ThumbsUp size={22} />
        <MessageCircle size={22} />
        <Send size={22} />
        <MoreHorizontal size={22} />
      </div>
      <div className="absolute inset-x-0 bottom-0 max-h-3/5 overflow-y-auto bg-gradient-to-t from-ink/80 to-transparent px-3 pt-10 pr-12 pb-3 text-white">
        <p className="flex items-center gap-2 text-small font-medium">
          <BrandAvatar who={who} size="xs" />
          {who.name}
          <span className="text-white/80">· Follow</span>
        </p>
        <p className="mt-1.5 text-small break-words whitespace-pre-line">
          {!text ? (
            <span className="text-white/70">{NO_CAPTION}</span>
          ) : (
            <CaptionText text={text} max={60} lines={1} more="… See more" moreClass="font-medium" />
          )}
        </p>
        <p className="mt-1.5 flex items-center gap-1.5 text-small text-white/90">
          <Music2 size={12} aria-hidden="true" /> {who.name} · Original audio
        </p>
      </div>
    </PhoneFrame>
  );
}

/** A Story, full screen: progress bars, page and time, close; "Send message" and reactions below. */
export function FacebookStory({ media }: ViewProps) {
  const who = useIdentity("facebook");
  const [frame, setFrame] = useState(0);
  const at = Math.min(frame, Math.max(0, media.length - 1));
  return (
    <PhoneFrame label="Facebook story, full screen" dark>
      <div className="absolute inset-0">
        <MediaView media={media[at]} className="size-full" />
      </div>
      <div className="absolute inset-x-0 top-0 bg-gradient-to-b from-ink/50 to-transparent pb-6 text-white">
        <StoryBars count={media.length} at={at} />
        <div className="flex items-center gap-2 px-3 pt-2">
          <BrandAvatar who={who} size="xs" ring />
          <span className="min-w-0 truncate text-small font-medium">{who.name}</span>
          <span className="text-small text-white/70">Just now</span>
          <span aria-hidden="true" className="ml-auto flex items-center gap-3">
            <MoreHorizontal size={18} />
            <X size={20} />
          </span>
        </div>
      </div>
      <FrameButtons count={media.length} at={at} onFrame={setFrame} />
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 flex items-center gap-2.5 px-3 pt-6 pb-4 text-white"
      >
        <span className="flex-1 rounded-full border border-white/70 px-3 py-2 text-small">
          Send message…
        </span>
        <ThumbsUp size={22} />
        <Heart size={22} />
      </div>
    </PhoneFrame>
  );
}

/** A Story in the feed: the stories row ("Create story", then this page's story first). */
export function FacebookStoryFeed({ media }: ViewProps) {
  const who = useIdentity("facebook");
  return (
    <PhoneFrame label="Facebook stories row" bottom={<FbNav />}>
      <FbTop opened={false} />
      <div aria-hidden="true" className="h-2 bg-soft" />
      <div className="flex gap-2 overflow-hidden px-3 py-3">
        <span
          aria-hidden="true"
          className="flex aspect-[9/16] w-20 shrink-0 flex-col justify-end overflow-hidden rounded-tile border border-line bg-soft"
        >
          <span className="bg-surface py-2 text-center text-small font-medium">Create story</span>
        </span>
        <span className="relative aspect-[9/16] w-20 shrink-0 overflow-hidden rounded-tile outline-2 outline-offset-2 outline-flash">
          <MediaView media={media[0]} className="size-full" />
          <span className="absolute top-1.5 left-1.5">
            <BrandAvatar who={who} size="xs" ring />
          </span>
          <span className="absolute inset-x-1.5 bottom-1.5 line-clamp-2 text-small font-medium text-white drop-shadow">
            {who.name}
          </span>
        </span>
        {[0, 1].map((i) => (
          <span
            key={i}
            aria-hidden="true"
            className="aspect-[9/16] w-20 shrink-0 rounded-tile bg-soft"
          />
        ))}
      </div>
      <div aria-hidden="true" className="h-2 bg-soft" />
      <div aria-hidden="true" className="flex items-center gap-2.5 px-3 pt-3">
        <span className="size-8 rounded-full bg-soft" />
        <Placeholder className="h-2.5 w-28" />
      </div>
    </PhoneFrame>
  );
}
